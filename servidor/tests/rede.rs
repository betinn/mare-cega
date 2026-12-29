//! De ponta a ponta: o servidor de verdade numa porta livre, falado por WebSocket.
//! Cada teste sobe o seu, então os limites de um não atrapalham o outro.

mod comum;

use std::io::{Read, Write};
use std::net::SocketAddr;
use std::time::{Duration, Instant};

use comum::frota_a;
use futures_util::{SinkExt, StreamExt};
use mare_cega::rede::rotas;
use serde_json::{Value, json};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::{sleep, timeout};
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::{Error, Message};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

const ORIGEM: &str = "http://jogo.test";
const ESPERA: Duration = Duration::from_secs(10);

async fn sobe() -> SocketAddr {
    let porta = TcpListener::bind("127.0.0.1:0").await.expect("porta livre");
    let endereco = porta.local_addr().expect("endereço");
    let app = rotas(vec![ORIGEM.to_owned()]).into_make_service_with_connect_info::<SocketAddr>();
    tokio::spawn(async move { axum::serve(porta, app).await });
    endereco
}

struct Cliente {
    fio: WebSocketStream<MaybeTlsStream<TcpStream>>,
    /// Tudo o que chegou, cru.
    lidas: Vec<String>,
}

/// `de` vai no `X-Forwarded-For`: como a conexão é local, o servidor o trata como o endereço.
async fn tenta_conectar(porta: SocketAddr, origem: Option<&str>, de: Option<&str>) -> Result<Cliente, u16> {
    let mut pedido = format!("ws://{porta}/ws").into_client_request().expect("pedido");
    if let Some(origem) = origem {
        pedido.headers_mut().insert("origin", origem.parse().expect("origem"));
    }
    if let Some(de) = de {
        pedido.headers_mut().insert("x-forwarded-for", de.parse().expect("endereço"));
    }
    match timeout(ESPERA, connect_async(pedido)).await.expect("conexão demorou") {
        Ok((fio, _)) => Ok(Cliente { fio, lidas: Vec::new() }),
        Err(Error::Http(resposta)) => Err(resposta.status().as_u16()),
        Err(outro) => panic!("conexão falhou: {outro}"),
    }
}

async fn conecta(porta: SocketAddr) -> Cliente {
    tenta_conectar(porta, Some(ORIGEM), None).await.expect("conectar")
}

async fn conecta_de(porta: SocketAddr, de: &str) -> Cliente {
    tenta_conectar(porta, Some(ORIGEM), Some(de)).await.expect("conectar")
}

impl Cliente {
    async fn manda(&mut self, v: Value) {
        self.texto(&v.to_string()).await;
    }

    async fn texto(&mut self, texto: &str) {
        self.fio.send(Message::text(texto)).await.expect("enviar");
    }

    /// Próxima mensagem, ou nada se a conexão fechou.
    async fn proxima(&mut self) -> Option<Value> {
        loop {
            match timeout(ESPERA, self.fio.next()).await.expect("o servidor ficou calado") {
                Some(Ok(Message::Text(texto))) => {
                    self.lidas.push(texto.to_string());
                    return Some(serde_json::from_str(&texto).expect("JSON"));
                }
                Some(Ok(Message::Ping(_) | Message::Pong(_))) => {}
                _ => return None,
            }
        }
    }

    async fn recebe(&mut self) -> Value {
        self.proxima().await.expect("conexão fechada")
    }

    /// Pula até a próxima mensagem do tipo.
    async fn ate(&mut self, t: &str) -> Value {
        loop {
            let v = self.recebe().await;
            if v["t"] == t {
                return v;
            }
            assert_ne!(v["t"], "erro", "esperava {t}");
        }
    }

    /// Lê até a conexão fechar e devolve o que chegou antes.
    async fn ate_fechar(&mut self) -> Vec<Value> {
        let mut antes = Vec::new();
        while let Some(v) = self.proxima().await {
            antes.push(v);
            assert!(antes.len() < 200, "não fechou");
        }
        antes
    }

    async fn erro(&mut self, codigo: &str) {
        let v = self.recebe().await;
        assert_eq!((&v["t"], &v["codigo"]), (&json!("erro"), &json!(codigo)), "{v}");
        assert!(v["texto"].is_string());
    }

    /// Fecha e espera o servidor responder.
    async fn sai_da_rede(mut self) {
        let _ = self.fio.close(None).await;
        while let Ok(Some(Ok(_))) = timeout(ESPERA, self.fio.next()).await {}
    }
}

/// Lê `sala` e devolve o código e a ficha.
async fn sala(c: &mut Cliente) -> (String, String) {
    let v = c.ate("sala").await;
    (v["codigo"].as_str().expect("código").to_owned(), v["ficha"].as_str().expect("ficha").to_owned())
}

async fn cria_duelo(c: &mut Cliente) -> (String, String) {
    c.manda(json!({"t": "criar", "modo": "duelo"})).await;
    sala(c).await
}

struct Duelo {
    porta: SocketAddr,
    codigo: String,
    a: Cliente,
    b: Cliente,
    fichas: [String; 2],
}

/// Os dois na sala, em `preparo`, com as mensagens de abertura já lidas.
async fn duelo() -> Duelo {
    let porta = sobe().await;
    let mut a = conecta(porta).await;
    let (codigo, ficha_a) = cria_duelo(&mut a).await;
    let mut b = conecta(porta).await;
    b.manda(json!({"t": "entrar", "codigo": codigo})).await;
    let (_, ficha_b) = sala(&mut b).await;
    a.ate("preparo").await;
    b.ate("preparo").await;
    Duelo { porta, codigo, a, b, fichas: [ficha_a, ficha_b] }
}

fn pronto() -> Value {
    json!({"t": "pronto", "frota": frota_a(), "cartas": ["salva", "casco", "sonar"]})
}

/// Duelo em batalha. O primeiro cliente devolvido é o que começa.
async fn batalha() -> Duelo {
    let mut d = duelo().await;
    d.a.manda(pronto()).await;
    d.a.ate("pronto").await;
    d.b.manda(pronto()).await;
    let va = d.a.ate("vez").await;
    d.b.ate("vez").await;
    if va["quem"] == "rival" {
        std::mem::swap(&mut d.a, &mut d.b);
        d.fichas.swap(0, 1);
    }
    d
}

async fn volta(porta: SocketAddr, codigo: &str, ficha: &str) -> Cliente {
    let mut c = conecta(porta).await;
    c.manda(json!({"t": "voltar", "codigo": codigo, "ficha": ficha})).await;
    c
}

fn chaves(v: &Value) -> Vec<&str> {
    let mut k: Vec<&str> = v.as_object().expect("objeto").keys().map(String::as_str).collect();
    k.sort_unstable();
    k
}

// ── Porta de entrada ────────────────────────────────────────────────

#[tokio::test]
async fn saude_responde_ok() {
    let porta = sobe().await;
    let resposta = tokio::task::spawn_blocking(move || {
        let mut fio = std::net::TcpStream::connect(porta).expect("conectar");
        fio.set_read_timeout(Some(ESPERA)).expect("prazo");
        fio.write_all(b"GET /saude HTTP/1.1\r\nHost: jogo.test\r\nConnection: close\r\n\r\n").expect("enviar");
        let mut texto = String::new();
        fio.read_to_string(&mut texto).expect("ler");
        texto
    });
    let texto = resposta.await.expect("tarefa");
    assert!(texto.starts_with("HTTP/1.1 200"), "{texto}");
    assert!(texto.ends_with("ok"), "{texto}");
}

#[tokio::test]
async fn origem_errada_ou_ausente_da_403() {
    let porta = sobe().await;
    for origem in [
        None,
        Some("http://outro.test"),
        Some("https://jogo.test"),
        Some("http://jogo.test.outro.test"),
        Some("http://jogo.test/"),
        Some("null"),
    ] {
        assert_eq!(tenta_conectar(porta, origem, None).await.err(), Some(403), "{origem:?}");
    }
    conecta(porta).await;
}

// ── Salas ───────────────────────────────────────────────────────────

#[tokio::test]
async fn criar_e_entrar() {
    let porta = sobe().await;
    let mut a = conecta(porta).await;
    a.manda(json!({"t": "criar", "modo": "duelo"})).await;
    let s = a.recebe().await;
    assert_eq!(chaves(&s), ["codigo", "ficha", "modo", "nivel", "t"]);
    assert_eq!((&s["t"], &s["modo"], &s["nivel"]), (&json!("sala"), &json!("duelo"), &json!(null)));
    let esperando = json!({"t": "rival", "estado": "esperando", "pronto": false, "prazo_ms": null});
    assert_eq!(a.recebe().await, esperando);

    let mut b = conecta(porta).await;
    b.manda(json!({"t": "entrar", "codigo": s["codigo"]})).await;
    let sb = b.recebe().await;
    assert_eq!(sb["codigo"], s["codigo"]);
    assert_ne!(sb["ficha"], s["ficha"]);
    let presente = json!({"t": "rival", "estado": "presente", "pronto": false, "prazo_ms": null});
    for c in [&mut a, &mut b] {
        assert_eq!(c.recebe().await, presente);
        let p = c.recebe().await;
        assert_eq!(p["t"], "preparo");
        let prazo = p["prazo_ms"].as_u64().expect("prazo");
        assert!((295_000..=300_000).contains(&prazo), "{prazo}");
    }
}

#[tokio::test]
async fn terceiro_nao_entra() {
    let d = duelo().await;
    let mut c = conecta(d.porta).await;
    c.manda(json!({"t": "entrar", "codigo": d.codigo})).await;
    c.erro("sala_nao_existe").await;
    assert!(c.ate_fechar().await.is_empty());

    // Nem numa sala contra a Maré.
    let mut m = conecta(d.porta).await;
    m.manda(json!({"t": "criar", "modo": "mare", "nivel": "ressaca"})).await;
    let (codigo, _) = sala(&mut m).await;
    let mut c = conecta(d.porta).await;
    c.manda(json!({"t": "entrar", "codigo": codigo})).await;
    c.erro("sala_nao_existe").await;
}

#[tokio::test]
async fn codigo_ou_ficha_errados() {
    let mut d = duelo().await;
    let mut outra = conecta(d.porta).await;
    let (_, ficha_de_outra) = cria_duelo(&mut outra).await;
    for pedido in [
        json!({"t": "entrar", "codigo": "000000"}),
        json!({"t": "voltar", "codigo": "000000", "ficha": d.fichas[0]}),
        json!({"t": "voltar", "codigo": d.codigo, "ficha": "0".repeat(32)}),
        json!({"t": "voltar", "codigo": d.codigo, "ficha": ""}),
        json!({"t": "voltar", "codigo": d.codigo, "ficha": ficha_de_outra}),
    ] {
        let mut c = conecta(d.porta).await;
        c.manda(pedido).await;
        c.erro("sala_nao_existe").await;
        assert!(c.ate_fechar().await.is_empty());
    }
    // Quem estava sentado continua: nada de `outra_conexao`.
    d.a.manda(json!({"t": "desistir"})).await;
    d.a.erro("fora_de_hora").await;
}

#[tokio::test]
async fn a_ficha_de_um_nunca_chega_ao_outro() {
    let mut d = batalha().await;
    d.a.manda(json!({"t": "atirar", "casa": 0})).await;
    d.a.ate("vez").await;
    d.b.ate("vez").await;
    let mut b2 = volta(d.porta, &d.codigo, &d.fichas[1]).await;
    b2.ate("estado").await;
    let antigas = d.b.ate_fechar().await;
    assert!(antigas.iter().any(|m| m["t"] == "encerrada"));
    d.a.manda(json!({"t": "desistir"})).await;
    d.a.ate("fim").await;
    b2.ate("fim").await;
    d.a.manda(json!({"t": "revanche"})).await;
    b2.manda(json!({"t": "revanche"})).await;
    d.a.ate("preparo").await;
    b2.ate("preparo").await;
    b2.manda(json!({"t": "sair"})).await;
    d.a.ate_fechar().await;
    b2.ate_fechar().await;

    let do_a = d.a.lidas.iter();
    let do_b = d.b.lidas.iter().chain(&b2.lidas);
    for texto in do_a {
        assert!(!texto.contains(&d.fichas[1]), "A recebeu a ficha de B: {texto}");
        assert!(!texto.contains(&d.fichas[0]) || texto.contains("\"sala\""), "ficha fora de `sala`: {texto}");
    }
    for texto in do_b {
        assert!(!texto.contains(&d.fichas[0]), "B recebeu a ficha de A: {texto}");
        assert!(!texto.contains(&d.fichas[1]) || texto.contains("\"sala\""), "ficha fora de `sala`: {texto}");
    }
}

#[tokio::test]
async fn queda_no_preparo_guarda_o_lugar_e_a_volta_traz_o_estado() {
    let mut d = duelo().await;
    d.a.manda(pronto()).await;
    d.a.ate("pronto").await;
    let aviso = d.b.ate("rival").await;
    // O rival só sabe que está pronto.
    assert_eq!(aviso, json!({"t": "rival", "estado": "presente", "pronto": true, "prazo_ms": null}));

    d.a.sai_da_rede().await;
    let aviso = d.b.ate("rival").await;
    assert_eq!(aviso["estado"], "ausente");
    let prazo = aviso["prazo_ms"].as_u64().expect("prazo");
    assert!((290_000..=300_000).contains(&prazo), "{prazo}");

    let mut a = volta(d.porta, &d.codigo, &d.fichas[0]).await;
    let s = a.recebe().await;
    assert_eq!((&s["t"], &s["codigo"], &s["ficha"]), (&json!("sala"), &json!(d.codigo), &json!(d.fichas[0])));
    let estado = json!({"t": "estado", "fase": "preparo", "pronto": true, "rival_presente": true,
                        "rival_pronto": false, "batalha": null});
    assert_eq!(a.recebe().await, estado);
    assert_eq!(d.b.ate("rival").await["estado"], "presente");
}

#[tokio::test]
async fn queda_na_batalha_da_um_minuto_e_a_volta_traz_o_retrato() {
    let mut d = batalha().await;
    d.b.sai_da_rede().await;
    let aviso = d.a.ate("rival").await;
    assert_eq!(aviso["estado"], "ausente");
    let prazo = aviso["prazo_ms"].as_u64().expect("prazo");
    assert!((55_000..=60_000).contains(&prazo), "{prazo}");

    let mut b = volta(d.porta, &d.codigo, &d.fichas[1]).await;
    b.ate("sala").await;
    let estado = b.recebe().await;
    assert_eq!((&estado["t"], &estado["fase"]), (&json!("estado"), &json!("batalha")));
    let batalha = &estado["batalha"];
    assert_eq!(batalha["frota"].as_array().unwrap().len(), 5);
    assert_eq!(batalha["mar_rival"], json!([]));
    assert_eq!(batalha["vez"]["quem"], "rival");
    let prazo = batalha["vez"]["prazo_ms"].as_u64().expect("prazo do turno");
    assert!(prazo <= 60_000, "{prazo}");
    assert_eq!(d.a.ate("rival").await["estado"], "presente");
}

#[tokio::test]
async fn voltar_fecha_a_conexao_antiga() {
    let mut d = duelo().await;
    let mut a = volta(d.porta, &d.codigo, &d.fichas[0]).await;
    a.ate("estado").await;
    let antigas = d.a.ate_fechar().await;
    assert_eq!(antigas, vec![json!({"t": "encerrada", "motivo": "outra_conexao"})]);
    a.manda(pronto()).await;
    a.ate("pronto").await;
}

#[tokio::test]
async fn voltar_depois_do_fim_repete_o_fim() {
    let mut d = batalha().await;
    d.a.manda(json!({"t": "desistir"})).await;
    let fim = d.a.ate("fim").await;
    let mut a = volta(d.porta, &d.codigo, &d.fichas[0]).await;
    let estado = a.ate("estado").await;
    assert_eq!((&estado["fase"], &estado["batalha"]), (&json!("fim"), &json!(null)));
    assert_eq!(a.ate("fim").await, fim);
}

#[tokio::test]
async fn revanche_quando_os_dois_pedem() {
    let mut d = batalha().await;
    d.a.manda(json!({"t": "revanche"})).await;
    d.a.erro("fora_de_hora").await;
    d.b.manda(json!({"t": "desistir"})).await;
    assert_eq!(d.a.ate("fim").await["resultado"], "vitoria");
    assert_eq!(d.b.ate("fim").await["motivo"], "desistencia");
    d.a.manda(json!({"t": "revanche"})).await;
    assert_eq!(d.a.recebe().await, json!({"t": "revanche", "quem": "voce"}));
    assert_eq!(d.b.recebe().await, json!({"t": "revanche", "quem": "rival"}));
    d.b.manda(json!({"t": "revanche"})).await;
    d.a.ate("preparo").await;
    d.b.ate("preparo").await;
    d.a.manda(pronto()).await;
    d.a.ate("pronto").await;
}

#[tokio::test]
async fn sair_encerra_a_sala_e_o_outro_vence_por_abandono() {
    let mut d = batalha().await;
    d.b.manda(json!({"t": "sair"})).await;
    d.b.ate_fechar().await;
    let resto = d.a.ate_fechar().await;
    let fim = resto.iter().find(|m| m["t"] == "fim").expect("fim");
    assert_eq!((&fim["resultado"], &fim["motivo"]), (&json!("vitoria"), &json!("abandono")));
    assert!(resto.iter().any(|m| m["t"] == "rival" && m["estado"] == "saiu"));
    assert_eq!(resto.last(), Some(&json!({"t": "encerrada", "motivo": "saiu"})));
    let mut c = conecta(d.porta).await;
    c.manda(json!({"t": "entrar", "codigo": d.codigo})).await;
    c.erro("sala_nao_existe").await;
}

#[tokio::test]
async fn frota_ou_cartas_invalidas_sao_recusadas_e_a_conexao_fica() {
    let mut d = duelo().await;
    let mut encostada = frota_a();
    encostada[4].casa = 10;
    let mut fora = frota_a();
    fora[4].casa = 200;
    for frota in [json!(encostada), json!(fora), json!(frota_a()[..4]), json!([])] {
        d.a.manda(json!({"t": "pronto", "frota": frota, "cartas": ["salva", "casco", "sonar"]})).await;
        d.a.erro("frota_invalida").await;
    }
    for cartas in [json!([]), json!(["salva", "casco"]), json!(["salva", "linha", "sonar"])] {
        d.a.manda(json!({"t": "pronto", "frota": frota_a(), "cartas": cartas})).await;
        d.a.erro("cartas_invalidas").await;
    }
    d.a.manda(json!({"t": "atirar", "casa": 0})).await;
    d.a.erro("fora_de_hora").await;
    d.a.manda(pronto()).await;
    d.a.ate("pronto").await;
    d.a.manda(pronto()).await;
    d.a.erro("fora_de_hora").await;
    // O rival não soube das recusas: só do pronto que valeu.
    let aviso = d.b.recebe().await;
    assert_eq!(aviso, json!({"t": "rival", "estado": "presente", "pronto": true, "prazo_ms": null}));
}

// ── Batalha ─────────────────────────────────────────────────────────

#[tokio::test]
async fn tiro_de_ponta_a_ponta_leva_o_tempo_do_documento() {
    let mut d = batalha().await;
    d.a.manda(json!({"t": "atirar", "casa": 0})).await;
    let voo = d.a.ate("voo").await;
    let saiu = Instant::now();
    assert_eq!(voo, json!({"t": "voo", "tiro": 1, "quem": "voce", "casa": 0, "ms": 1700}));
    assert_eq!(d.b.ate("voo").await["quem"], "rival");

    let meu = d.a.recebe().await;
    let caiu = saiu.elapsed();
    assert!(caiu >= Duration::from_millis(1750), "o tiro saiu antes da folga: {caiu:?}");
    assert!(caiu < Duration::from_millis(3500), "{caiu:?}");
    assert_eq!((&meu["resultado"], &meu["navio"]), (&json!("acerto"), &json!(null)));
    let dele = d.b.recebe().await;
    assert_eq!((&dele["resultado"], &dele["navio"]), (&json!("acerto"), &json!("galeao")));
    assert_eq!((&meu["ms"], &dele["ms"]), (&json!(1200), &json!(1200)));

    let vez = d.a.recebe().await;
    assert!(saiu.elapsed() - caiu >= Duration::from_millis(1100));
    assert_eq!((&vez["t"], &vez["quem"], &vez["prazo_ms"]), (&json!("vez"), &json!("rival"), &json!(60_000)));
}

#[tokio::test]
async fn o_casco_pela_rede() {
    let mut d = batalha().await;
    d.a.manda(json!({"t": "atirar", "casa": 0})).await;
    let n = d.b.ate("voo").await["tiro"].as_u64().unwrap();
    d.b.manda(json!({"t": "defender", "tiro": n + 1})).await;
    d.b.erro("tarde").await;
    d.b.manda(json!({"t": "defender", "tiro": n})).await;
    assert_eq!(d.b.ate("tiro").await["resultado"], "defendido");
    assert_eq!(d.a.ate("tiro").await["resultado"], "defendido");
    d.b.manda(json!({"t": "defender", "tiro": n})).await;
    d.b.erro("tarde").await;
}

#[tokio::test]
async fn o_casco_ainda_vale_logo_depois_do_voo() {
    let mut d = batalha().await;
    d.a.manda(json!({"t": "atirar", "casa": 0})).await;
    let n = d.b.ate("voo").await["tiro"].clone();
    // O voo dura 1700 ms e a folga é de 150.
    sleep(Duration::from_millis(1730)).await;
    d.b.manda(json!({"t": "defender", "tiro": n})).await;
    assert_eq!(d.b.recebe().await["resultado"], "defendido");
}

#[tokio::test]
async fn voltar_com_a_bala_no_ar_traz_a_vez_depois() {
    let mut d = batalha().await;
    d.a.manda(json!({"t": "atirar", "casa": 99})).await;
    d.a.ate("voo").await;
    let mut a = volta(d.porta, &d.codigo, &d.fichas[0]).await;
    let estado = a.ate("estado").await;
    assert_eq!(estado["batalha"]["vez"], json!(null));
    assert_eq!(a.ate("vez").await["quem"], "rival");
}

#[tokio::test]
async fn contra_a_mare() {
    let porta = sobe().await;
    let mut c = conecta(porta).await;
    c.manda(json!({"t": "criar", "modo": "mare", "nivel": "calmaria"})).await;
    let s = c.ate("sala").await;
    assert_eq!((&s["modo"], &s["nivel"]), (&json!("mare"), &json!("calmaria")));
    assert_eq!(c.ate("preparo").await["prazo_ms"], json!(null));
    c.manda(pronto()).await;
    c.ate("pronto").await;
    let estado = c.ate("estado").await;
    assert_eq!(estado["fase"], "batalha");
    let vez = c.ate("vez").await;
    assert_eq!((&vez["quem"], &vez["prazo_ms"]), (&json!("voce"), &json!(null)));

    c.manda(json!({"t": "atirar", "casa": 99})).await;
    // A Maré joga o turno dela e a vez volta.
    loop {
        let m = c.ate("vez").await;
        if m["quem"] == "voce" {
            break;
        }
    }
    c.manda(json!({"t": "desistir"})).await;
    assert_eq!(c.ate("fim").await["resultado"], "derrota");
    c.manda(json!({"t": "revanche"})).await;
    assert_eq!(c.ate("revanche").await["quem"], "voce");
    c.ate("preparo").await;
}

// ── Limites ─────────────────────────────────────────────────────────

/// Numa sala aberta, o quadro derruba a conexão sem resposta.
async fn derruba(porta: SocketAddr, de: &str, quadro: Message) {
    let mut c = conecta_de(porta, de).await;
    cria_duelo(&mut c).await;
    c.ate("rival").await;
    let mostra = format!("{quadro:?}");
    c.fio.send(quadro).await.expect("enviar");
    let resposta = c.proxima().await;
    assert_eq!(resposta, None, "o servidor não fechou depois de {mostra:.80}");
}

fn com_tamanho(n: usize) -> String {
    let base = r#"{"t":"revanche"}"#;
    format!("{base}{}", " ".repeat(n - base.len()))
}

#[tokio::test]
async fn ate_um_kb_passa_e_acima_fecha() {
    let porta = sobe().await;
    let mut c = conecta(porta).await;
    cria_duelo(&mut c).await;
    c.ate("rival").await;
    c.texto(&com_tamanho(1024)).await;
    c.erro("fora_de_hora").await;
    derruba(porta, "192.0.2.1", Message::text(com_tamanho(1025))).await;
    derruba(porta, "192.0.2.2", Message::text(com_tamanho(20_000))).await;
}

#[tokio::test]
async fn mensagem_que_nao_se_entende_fecha() {
    let porta = sobe().await;
    let quadros = [
        "{",
        "isso não é JSON",
        "",
        r#"{"t":"voar"}"#,
        r#"{"casa":1}"#,
        r#"{"t":"revanche","x":1}"#,
        r#"{"t":"atirar"}"#,
        r#"{"t":"atirar","casa":-1}"#,
        r#"{"t":"atirar","casa":300}"#,
        r#"{"t":"carta","carta":"sereia"}"#,
        r#"{"t":"carta","carta":"farol","x":1}"#,
        r#"{"t":"revanche"}{"t":"revanche"}"#,
    ];
    for (k, texto) in quadros.into_iter().enumerate() {
        derruba(porta, &format!("192.0.2.{}", k + 1), Message::text(texto)).await;
    }
    derruba(porta, "192.0.2.100", Message::binary(br#"{"t":"revanche"}"#.to_vec())).await;
}

/// Documento, §2: "um objeto JSON por quadro de texto, com o campo `t` dizendo o tipo".
#[tokio::test]
async fn quadro_que_nao_e_um_objeto_fecha() {
    let porta = sobe().await;
    derruba(porta, "192.0.2.1", Message::text(r#"["revanche"]"#)).await;
}

#[tokio::test]
async fn primeira_mensagem_invalida_fecha() {
    let porta = sobe().await;
    for texto in ["{", r#"{"t":"criar","modo":"duelo","x":1}"#, r#"{"t":"criar","modo":"solo"}"#] {
        let mut c = conecta(porta).await;
        c.texto(texto).await;
        assert!(c.ate_fechar().await.is_empty(), "{texto}");
    }
}

#[tokio::test]
async fn comando_antes_de_entrar_em_sala_da_erro_e_fecha() {
    let porta = sobe().await;
    let pedidos = [
        json!({"t": "atirar", "casa": 0}),
        pronto(),
        json!({"t": "carta", "carta": "farol"}),
        json!({"t": "defender", "tiro": 1}),
        json!({"t": "desistir"}),
        json!({"t": "revanche"}),
        json!({"t": "sair"}),
        json!({"t": "criar", "modo": "duelo", "nivel": "ressaca"}),
    ];
    for pedido in pedidos {
        let mut c = conecta(porta).await;
        c.manda(pedido.clone()).await;
        let resto = c.ate_fechar().await;
        assert_eq!(resto.len(), 1, "{pedido}: {resto:?}");
        assert_eq!(resto[0]["t"], "erro", "{pedido}");
    }
}

#[tokio::test]
async fn folga_de_20_mensagens_e_depois_10_por_segundo() {
    let porta = sobe().await;
    let mut c = conecta(porta).await;
    cria_duelo(&mut c).await;
    c.ate("rival").await;
    let pedido = json!({"t": "revanche"});
    for _ in 0..19 {
        c.manda(pedido.clone()).await;
    }
    for _ in 0..19 {
        c.erro("fora_de_hora").await;
    }
    // Um segundo devolve dez fichas.
    sleep(Duration::from_millis(1100)).await;
    for _ in 0..9 {
        c.manda(pedido.clone()).await;
    }
    for _ in 0..9 {
        c.erro("fora_de_hora").await;
    }
    for _ in 0..40 {
        // O servidor pode fechar no meio do envio.
        if c.fio.send(Message::text(pedido.to_string())).await.is_err() {
            break;
        }
    }
    let respostas = c.ate_fechar().await.len();
    assert!(respostas < 30, "respondeu {respostas} de 40");
}

#[tokio::test]
async fn doze_conexoes_por_endereco() {
    let porta = sobe().await;
    for de in [None, Some("192.0.2.7")] {
        let mut abertas = Vec::new();
        for k in 0..12 {
            abertas.push(tenta_conectar(porta, Some(ORIGEM), de).await.unwrap_or_else(|s| panic!("{k}: {s}")));
        }
        assert!(tenta_conectar(porta, Some(ORIGEM), de).await.is_err(), "a 13ª entrou ({de:?})");
        conecta_de(porta, "192.0.2.8").await.sai_da_rede().await;
        // Fechar uma devolve o lugar.
        abertas.pop().unwrap().sai_da_rede().await;
        let mut entrou = false;
        for _ in 0..50 {
            if let Ok(c) = tenta_conectar(porta, Some(ORIGEM), de).await {
                abertas.push(c);
                entrou = true;
                break;
            }
            sleep(Duration::from_millis(20)).await;
        }
        assert!(entrou, "o lugar não voltou ({de:?})");
    }
}

#[tokio::test]
async fn vinte_tentativas_por_minuto_e_por_endereco() {
    let porta = sobe().await;
    let de = "203.0.113.5";
    let mut criador = conecta_de(porta, de).await;
    let (codigo, _) = cria_duelo(&mut criador).await;
    for k in 0..19 {
        let mut c = conecta_de(porta, de).await;
        c.manda(json!({"t": "entrar", "codigo": "000000"})).await;
        c.erro("sala_nao_existe").await;
        assert!(c.ate_fechar().await.is_empty(), "{k}");
    }
    // Esgotado, nem o código certo entra.
    for pedido in [json!({"t": "entrar", "codigo": codigo}), json!({"t": "criar", "modo": "duelo"})] {
        let mut c = conecta_de(porta, de).await;
        c.manda(pedido).await;
        c.erro("muitas_tentativas").await;
        assert!(c.ate_fechar().await.is_empty());
    }
    let mut outro = conecta_de(porta, "203.0.113.6").await;
    outro.manda(json!({"t": "entrar", "codigo": codigo})).await;
    outro.ate("sala").await;
}

#[tokio::test]
async fn duzentas_salas_no_total() {
    let porta = sobe().await;
    for k in 0..200 {
        let mut c = conecta_de(porta, &format!("198.51.100.{}", k / 20 + 1)).await;
        cria_duelo(&mut c).await;
        c.sai_da_rede().await;
    }
    let mut c = conecta_de(porta, "198.51.100.200").await;
    c.manda(json!({"t": "criar", "modo": "duelo"})).await;
    c.erro("lotado").await;
    assert!(c.ate_fechar().await.is_empty());
}

#[tokio::test]
async fn quatrocentas_conexoes_no_total() {
    let porta = sobe().await;
    let mut abertas = Vec::with_capacity(400);
    for k in 0..400 {
        abertas.push(conecta_de(porta, &format!("198.51.100.{}", k / 12 + 1)).await);
    }
    assert!(tenta_conectar(porta, Some(ORIGEM), Some("198.51.100.200")).await.is_err(), "a 401ª entrou");
}

/// Espera tempo de verdade: `cargo test -- --ignored`.
#[tokio::test]
#[ignore = "leva mais de 10 s"]
async fn sem_primeira_mensagem_fecha_em_10_s() {
    let porta = sobe().await;
    let mut c = conecta(porta).await;
    let inicio = Instant::now();
    let fim = timeout(Duration::from_secs(15), c.fio.next()).await.expect("não fechou");
    assert!(!matches!(fim, Some(Ok(Message::Text(_)))));
    let levou = inicio.elapsed();
    assert!((9..=12).contains(&levou.as_secs()), "{levou:?}");
}

// ── Canhão ──────────────────────────────────────────────────────────

#[tokio::test]
async fn sala_comum_nao_fala_de_canhao() {
    let porta = sobe().await;
    let mut c = conecta(porta).await;
    c.manda(json!({"t": "criar", "modo": "mare", "nivel": "ressaca"})).await;
    assert_eq!(chaves(&c.ate("sala").await), ["codigo", "ficha", "modo", "nivel", "t"]);
    c.ate("preparo").await;
    c.manda(pronto()).await;
    assert!(c.ate("vez").await.get("vento").is_none());
    c.manda(json!({"t": "disparar", "giro": 0.0, "forca": 0.5})).await;
    c.erro("fora_de_hora").await;
}

#[tokio::test]
async fn canhao_contra_a_mare_de_ponta_a_ponta() {
    let porta = sobe().await;
    let mut c = conecta(porta).await;
    c.manda(json!({"t": "criar", "modo": "mare", "nivel": "tormenta", "canhao": true})).await;
    assert_eq!(c.ate("sala").await["canhao"], json!(true));
    c.ate("preparo").await;
    c.manda(pronto()).await;
    let vez = c.ate("vez").await;
    assert!(vez["vento"]["x"].is_number() && vez["vento"]["z"].is_number(), "{vez}");

    c.manda(json!({"t": "atirar", "casa": 99})).await;
    c.erro("fora_de_hora").await;
    c.manda(json!({"t": "disparar", "giro": 2.0, "forca": 0.5})).await;
    c.erro("mira_invalida").await;

    let saiu = Instant::now();
    c.manda(json!({"t": "disparar", "giro": 0.1, "forca": 0.6})).await;
    let voo = c.ate("voo").await;
    assert!(voo["bala"]["vel"].is_number(), "{voo}");
    let tiro = c.ate("tiro").await;
    assert_eq!(tiro["casa"], voo["casa"]);
    let levou = saiu.elapsed().as_millis() as u64;
    let ms = voo["ms"].as_u64().expect("ms");
    assert!(levou >= ms + 150 && levou < ms + 1500, "voo de {ms} ms levou {levou}");

    // A Maré responde com o canhão dela, e a vez volta com vento.
    let voo = loop {
        let m = c.recebe().await;
        assert_ne!(m["t"], "erro", "{m}");
        if m["t"] == "voo" && m["quem"] == "rival" {
            break m;
        }
    };
    assert!(voo.get("bala").is_none(), "{voo}");
    let vez = loop {
        let m = c.ate("vez").await;
        if m["quem"] == "voce" {
            break m;
        }
    };
    assert!(vez["vento"].is_object());
}

#[tokio::test]
async fn no_duelo_quem_entra_fica_sabendo_que_a_sala_e_de_canhao() {
    let porta = sobe().await;
    let mut a = conecta(porta).await;
    a.manda(json!({"t": "criar", "modo": "duelo", "canhao": true})).await;
    let s = a.ate("sala").await;
    assert_eq!(s["canhao"], json!(true));
    let mut b = conecta(porta).await;
    b.manda(json!({"t": "entrar", "codigo": s["codigo"]})).await;
    assert_eq!(b.ate("sala").await["canhao"], json!(true));
    a.ate("preparo").await;
    b.ate("preparo").await;
    a.manda(pronto()).await;
    b.manda(pronto()).await;
    let (va, vb) = (a.ate("vez").await, b.ate("vez").await);
    assert_eq!(va["vento"], vb["vento"]);
    let (da_vez, outro) = if va["quem"] == "voce" { (&mut a, &mut b) } else { (&mut b, &mut a) };
    outro.manda(json!({"t": "disparar", "giro": 0.0, "forca": 0.5})).await;
    outro.erro("fora_de_hora").await;
    da_vez.manda(json!({"t": "disparar", "giro": 0.0, "forca": 0.5})).await;
    assert!(da_vez.ate("voo").await.get("bala").is_some());
    assert!(outro.ate("voo").await.get("bala").is_none());
}

#[tokio::test]
async fn tempestade_pela_rede() {
    let porta = sobe().await;
    let mut a = conecta(porta).await;
    a.manda(json!({"t": "criar", "modo": "tempestade"})).await;
    let (codigo, _) = sala(&mut a).await;
    let mut b = conecta(porta).await;
    b.manda(json!({"t": "entrar", "codigo": codigo})).await;
    sala(&mut b).await;
    b.manda(json!({"t": "comecar"})).await;
    assert_eq!(a.ate("arena").await["eu"], 0);
    assert_eq!(b.ate("arena").await["eu"], 1);
    let antes = a.ate("mar").await["k"].as_u64().unwrap();
    assert_eq!(a.ate("mar").await["k"].as_u64().unwrap(), antes + 4);
    a.manda(json!({"t": "fogo", "giro": 0.5, "alcance": 9})).await;
    loop {
        let v = a.recebe().await;
        if v["t"] == "erro" {
            assert_eq!(v["codigo"], "fora_de_hora", "a largada ainda não foi");
            break;
        }
    }
    // Tempestade com canhão não existe.
    let mut c = conecta(porta).await;
    c.manda(json!({"t": "criar", "modo": "tempestade", "canhao": true})).await;
    c.erro("fora_de_hora").await;
}
