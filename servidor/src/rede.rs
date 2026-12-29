//! HTTP e WebSocket: quem pode entrar, quanto pode mandar e para qual sala vai.

use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use axum::Router;
use axum::extract::ws::{Message, WebSocket};
use axum::extract::{ConnectInfo, State, WebSocketUpgrade};
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use tokio::sync::{mpsc, oneshot};
use tokio::time::{Instant, interval, timeout};

use crate::limite::{Balde, Passe, Porteiro};
use crate::partida::Lado;
use crate::protocolo::{Codigo, Entrada, Modo, Saida};
use crate::sala::{Pedido, Porta, Porto};

/// Commit e PR, postos pelo Actions.
pub const VERSAO: &str = match option_env!("MARE_VERSAO") {
    Some(versao) => versao,
    None => "local",
};

pub const TAMANHO: usize = 1024;
const PRIMEIRA: Duration = Duration::from_secs(10);
const PING: Duration = Duration::from_secs(20);
const SILENCIO: Duration = Duration::from_secs(60);
const ENVIO: Duration = Duration::from_secs(10);

#[derive(Clone)]
pub struct Casa {
    porto: Porto,
    porteiro: Porteiro,
    origens: Arc<[String]>,
    conexoes: Arc<AtomicU64>,
}

pub fn rotas(origens: Vec<String>) -> Router {
    let casa = Casa {
        porto: Porto::default(),
        porteiro: Porteiro::default(),
        origens: origens.into(),
        conexoes: Arc::default(),
    };
    Router::new()
        .route("/saude", get(|| async { "ok" }))
        .route("/versao", get(|| async { VERSAO }))
        .route("/ws", get(ws))
        .with_state(casa)
}

async fn ws(
    State(casa): State<Casa>,
    ConnectInfo(par): ConnectInfo<SocketAddr>,
    cabecalhos: HeaderMap,
    pedido: WebSocketUpgrade,
) -> Response {
    // Outro site não pode abrir partida pelo navegador de quem o visita.
    let origem = cabecalhos.get(header::ORIGIN).and_then(|o| o.to_str().ok()).unwrap_or_default();
    if !casa.origens.iter().any(|o| o == origem) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Some(passe) = casa.porteiro.entra(endereco(par, &cabecalhos)) else {
        return StatusCode::TOO_MANY_REQUESTS.into_response();
    };
    pedido
        .max_message_size(TAMANHO)
        .max_frame_size(TAMANHO)
        .read_buffer_size(2 * TAMANHO)
        .write_buffer_size(0)
        .max_write_buffer_size(64 * 1024)
        .on_upgrade(move |fio| atende(casa, passe, fio))
}

/// Atrás do proxy local, o endereço é o último que o proxy anotou. Fora dele, o da conexão.
fn endereco(par: SocketAddr, cabecalhos: &HeaderMap) -> IpAddr {
    let anotado = || {
        let valor = cabecalhos.get_all("x-forwarded-for").iter().next_back()?.to_str().ok()?;
        valor.rsplit(',').next()?.trim().parse().ok()
    };
    if par.ip().is_loopback() { anotado().unwrap_or(par.ip()) } else { par.ip() }
}

async fn atende(casa: Casa, passe: Passe, mut fio: WebSocket) {
    let conexao = casa.conexoes.fetch_add(1, Ordering::Relaxed);
    let (sai, mut fila) = mpsc::channel(64);
    let sentou = match timeout(PRIMEIRA, primeira(&mut fio)).await {
        Ok(Some(entrada)) => acha_lugar(&casa, &passe, conexao, sai, entrada).await,
        _ => return,
    };
    match sentou {
        Ok((porta, lado)) => {
            conversa(&mut fio, &porta, lado, conexao, &mut fila).await;
            let _ = porta.send(Pedido::Caiu { lado, conexao }).await;
        }
        Err(codigo) => {
            if let Ok(texto) = serde_json::to_string(&Saida::from(codigo)) {
                let _ = envia(&mut fio, Message::text(texto)).await;
            }
        }
    }
    let _ = envia(&mut fio, Message::Close(None)).await;
}

/// Só objeto: o serde aceitaria também a forma de lista.
fn le(texto: &str) -> Option<Entrada> {
    if texto.trim_start().starts_with('{') { serde_json::from_str(texto).ok() } else { None }
}

async fn primeira(fio: &mut WebSocket) -> Option<Entrada> {
    loop {
        match fio.recv().await?.ok()? {
            Message::Text(texto) => return le(&texto),
            Message::Ping(_) | Message::Pong(_) => {}
            _ => return None,
        }
    }
}

async fn acha_lugar(
    casa: &Casa,
    passe: &Passe,
    conexao: u64,
    fio: mpsc::Sender<String>,
    entrada: Entrada,
) -> Result<(Porta, Lado), Codigo> {
    if !passe.tenta() {
        return Err(Codigo::MuitasTentativas);
    }
    let achada = |codigo: &str| casa.porto.acha(codigo).ok_or(Codigo::SalaNaoExiste);
    let (porta, ficha) = match entrada {
        Entrada::Criar { modo: Modo::Mare, nivel: Some(nivel), canhao } => {
            (casa.porto.abre(Modo::Mare, Some(nivel), canhao)?, None)
        }
        Entrada::Criar { modo: Modo::Duelo, nivel: None, canhao } => {
            (casa.porto.abre(Modo::Duelo, None, canhao)?, None)
        }
        // Com nível, uma pessoa contra bots. Sem nível, sala para chamar gente.
        Entrada::Criar { modo: Modo::Tempestade, nivel, canhao: false } => {
            (casa.porto.abre(Modo::Tempestade, nivel, false)?, None)
        }
        Entrada::Entrar { codigo } => (achada(&codigo)?, None),
        Entrada::Voltar { codigo, ficha } => (achada(&codigo)?, Some(ficha)),
        _ => return Err(Codigo::ForaDeHora),
    };
    let (resposta, espera) = oneshot::channel();
    let pedido = Pedido::Senta { conexao, fio, ficha, resposta };
    porta.send(pedido).await.map_err(|_| Codigo::SalaNaoExiste)?;
    let lado = espera.await.ok().flatten().ok_or(Codigo::SalaNaoExiste)?;
    Ok((porta, lado))
}

/// Leva e traz mensagens até um dos lados fechar.
async fn conversa(fio: &mut WebSocket, porta: &Porta, lado: Lado, conexao: u64, fila: &mut mpsc::Receiver<String>) {
    let mut balde = Balde::novo(std::time::Instant::now());
    let mut ouvido = Instant::now();
    let mut ping = interval(PING);
    loop {
        tokio::select! {
            texto = fila.recv() => {
                let Some(texto) = texto else { return };
                if !envia(fio, Message::text(texto)).await {
                    return;
                }
            }
            quadro = fio.recv() => {
                let Some(Ok(quadro)) = quadro else { return };
                ouvido = Instant::now();
                if !balde.tira(std::time::Instant::now()) {
                    return;
                }
                match quadro {
                    Message::Text(texto) => {
                        let Some(entrada) = le(&texto) else { return };
                        if porta.send(Pedido::Comando { lado, conexao, entrada }).await.is_err() {
                            return;
                        }
                    }
                    Message::Ping(_) | Message::Pong(_) => {}
                    _ => return,
                }
            }
            _ = ping.tick() => {
                if ouvido.elapsed() > SILENCIO || !envia(fio, Message::Ping(Default::default())).await {
                    return;
                }
            }
        }
    }
}

/// Quem não lê não segura o servidor.
async fn envia(fio: &mut WebSocket, quadro: Message) -> bool {
    matches!(timeout(ENVIO, fio.send(quadro)).await, Ok(Ok(())))
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn endereco_vem_do_proxy_so_quando_ele_e_local() {
        let mut h = HeaderMap::new();
        h.insert("x-forwarded-for", "198.51.100.9, 203.0.113.7".parse().unwrap());
        let local = "127.0.0.1:1".parse().unwrap();
        let fora = "192.0.2.4:1".parse().unwrap();
        assert_eq!(endereco(local, &h), "203.0.113.7".parse::<IpAddr>().unwrap());
        assert_eq!(endereco(fora, &h), "192.0.2.4".parse::<IpAddr>().unwrap());
    }
}
