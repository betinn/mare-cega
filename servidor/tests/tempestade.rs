//! A sala da Tempestade por dentro: sem rede e com o relógio adiantado, uma partida inteira leva um instante.

use std::time::Duration;

use mare_cega::protocolo::{Codigo, Entrada, Modo, Nivel};
use mare_cega::sala::{ARENAS, Pedido, Porta, Porto};
use serde_json::Value;
use tokio::sync::{mpsc, oneshot};
use tokio::time::{sleep, timeout};

struct Pessoa {
    porta: Porta,
    fila: mpsc::Receiver<String>,
    conexao: u64,
    lugar: usize,
    ficha: String,
}

async fn senta(porta: &Porta, conexao: u64, ficha: Option<String>) -> Option<Pessoa> {
    let (fio, fila) = mpsc::channel(64);
    let (resposta, espera) = oneshot::channel();
    porta.send(Pedido::Senta { conexao, fio, ficha, resposta }).await.ok()?;
    let lugar = espera.await.ok()??;
    let mut p = Pessoa { porta: porta.clone(), fila, conexao, lugar, ficha: String::new() };
    let sala = p.ate("sala").await;
    assert_eq!(sala["modo"], "tempestade");
    p.ficha = sala["ficha"].as_str().unwrap().to_owned();
    Some(p)
}

impl Pessoa {
    async fn proxima(&mut self) -> Option<Value> {
        let texto = timeout(Duration::from_secs(300), self.fila.recv()).await.expect("a sala ficou calada")?;
        Some(serde_json::from_str(&texto).unwrap())
    }

    async fn ate(&mut self, t: &str) -> Value {
        loop {
            let v = self.proxima().await.expect("a sala fechou");
            if v["t"] == t {
                return v;
            }
        }
    }

    async fn manda(&self, entrada: Entrada) {
        let _ = self.porta.send(Pedido::Comando { lado: self.lugar, conexao: self.conexao, entrada }).await;
    }

    async fn cai(self) -> (usize, String) {
        self.porta.send(Pedido::Caiu { lado: self.lugar, conexao: self.conexao }).await.unwrap();
        (self.lugar, self.ficha)
    }
}

fn sozinho(porto: &Porto) -> Porta {
    porto.abre(Modo::Tempestade, Some(Nivel::Ressaca), false).unwrap()
}

fn com_amigos(porto: &Porto) -> Porta {
    porto.abre(Modo::Tempestade, None, false).unwrap()
}

#[tokio::test(start_paused = true)]
async fn partida_inteira_contra_bots_e_outra_em_seguida() {
    let porto = Porto::default();
    let mut eu = senta(&sozinho(&porto), 1, None).await.unwrap();
    let saguao = eu.ate("saguao").await;
    let bots = saguao["lugares"].as_array().unwrap().iter().filter(|l| l["bot"] == true).count();
    assert_eq!((bots, saguao["fase"].as_str()), (4, Some("batalha")));
    let arena = eu.ate("arena").await;
    assert_eq!((arena["n"].as_array().unwrap().len(), arena["eu"].as_u64()), (5, Some(0)));

    let (mut fundos, mut mares, mut balas) = (Vec::new(), 0, 0);
    let podio = loop {
        let v = eu.proxima().await.unwrap();
        match v["t"].as_str().unwrap() {
            "afundou" => fundos.push(v["lugar"].as_u64().unwrap()),
            "mar" => mares += 1,
            "bala" => {
                assert_ne!(v["de"], 0, "ninguém atira por quem está presente");
                balas += 1;
            }
            "podio" => break v,
            _ => {}
        }
    };
    assert_eq!(fundos, [5, 4, 3, 2]);
    assert!(mares > 100 && balas > 30, "{mares} retratos, {balas} balas");
    assert_eq!(podio["ordem"][0]["lugar"], 1);

    eu.manda(Entrada::Comecar {}).await;
    let arena = eu.ate("arena").await;
    assert_eq!(arena["k"], 0);
    assert!(arena["naus"].as_array().unwrap().iter().all(|n| n["vida"] == 5));
}

#[tokio::test(start_paused = true)]
async fn cinco_entram_pelo_codigo_e_o_sexto_nao() {
    let porto = Porto::default();
    let porta = com_amigos(&porto);
    let mut todos = Vec::new();
    for c in 0..5 {
        todos.push(senta(&porta, c, None).await.unwrap());
    }
    assert!(senta(&porta, 9, None).await.is_none());
    todos[3].manda(Entrada::Nome { nome: " Zé ".into() }).await;
    todos[3].manda(Entrada::Comecar {}).await;
    for (i, p) in todos.iter_mut().enumerate() {
        let arena = p.ate("arena").await;
        assert_eq!(arena["eu"], i);
    }
    // Outra pessoa vê o nome novo.
    let mut volta = senta(&porta, 20, Some(todos[0].ficha.clone())).await.unwrap();
    assert_eq!(volta.ate("saguao").await["lugares"][3]["nome"], "Zé");
}

#[tokio::test(start_paused = true)]
async fn quem_cai_volta_ao_mesmo_barco_e_um_bot_atira_por_ele() {
    let porto = Porto::default();
    let porta = com_amigos(&porto);
    let mut a = senta(&porta, 1, None).await.unwrap();
    let b = senta(&porta, 2, None).await.unwrap();
    a.manda(Entrada::Comecar {}).await;
    a.ate("arena").await;
    sleep(Duration::from_secs(5)).await;
    let (lugar, ficha) = b.cai().await;
    loop {
        let v = a.ate("bala").await;
        if v["de"] == lugar {
            break;
        }
    }
    assert!(senta(&porta, 3, Some("0".repeat(32))).await.is_none(), "ficha errada");
    let mut b = senta(&porta, 4, Some(ficha)).await.unwrap();
    assert_eq!(b.lugar, lugar);
    let arena = b.ate("arena").await;
    assert_eq!(arena["eu"], lugar);
    assert!(arena["k"].as_u64().unwrap() > 100);
    // A conexão antiga não manda mais nada.
    let velha = Pessoa { conexao: 2, fila: mpsc::channel(1).1, porta: porta.clone(), lugar, ficha: String::new() };
    velha.manda(Entrada::Sair {}).await;
    b.ate("mar").await;
}

#[tokio::test(start_paused = true)]
async fn quem_chega_no_meio_assume_um_barco_que_navega() {
    let porto = Porto::default();
    let porta = com_amigos(&porto);
    let mut a = senta(&porta, 1, None).await.unwrap();
    a.manda(Entrada::Comecar {}).await;
    a.ate("arena").await;
    let mut b = senta(&porta, 2, None).await.unwrap();
    let arena = b.ate("arena").await;
    assert_eq!(arena["naus"][b.lugar]["lugar"], 0);
    let saguao = a.ate("saguao").await;
    assert_eq!(saguao["lugares"][b.lugar]["bot"], false);
}

#[tokio::test(start_paused = true)]
async fn outra_partida_espera_os_demais_so_ate_o_prazo() {
    let porto = Porto::default();
    let porta = com_amigos(&porto);
    let mut a = senta(&porta, 1, None).await.unwrap();
    let mut b = senta(&porta, 2, None).await.unwrap();
    a.manda(Entrada::Comecar {}).await;
    // No meio da partida, com gente no mar, não recomeça.
    a.manda(Entrada::Comecar {}).await;
    assert_eq!(a.ate("erro").await["codigo"], "fora_de_hora");
    tokio::join!(a.ate("podio"), b.ate("podio"));
    a.manda(Entrada::Comecar {}).await;
    let saguao = loop {
        let v = b.ate("saguao").await;
        if v["prazo_ms"].is_number() {
            break v;
        }
    };
    assert_eq!(saguao["lugares"][0]["pronto"], true);
    assert_eq!(b.ate("arena").await["k"], 0);
}

#[tokio::test(start_paused = true)]
async fn a_sala_acaba_quando_todos_saem_ou_somem() {
    let porto = Porto::default();
    let a = senta(&sozinho(&porto), 1, None).await.unwrap();
    a.manda(Entrada::Sair {}).await;
    sleep(Duration::from_millis(100)).await;
    assert_eq!(porto.abertas(), 0);
    let b = senta(&sozinho(&porto), 2, None).await.unwrap();
    b.cai().await;
    sleep(Duration::from_secs(60)).await;
    assert_eq!(porto.abertas(), 1, "o lugar ainda está guardado");
    sleep(Duration::from_secs(60)).await;
    assert_eq!(porto.abertas(), 0);
}

#[tokio::test(start_paused = true)]
async fn o_limite_de_arenas_nao_fecha_as_outras_salas() {
    let porto = Porto::default();
    let abertas: Vec<Porta> = (0..ARENAS).map(|_| com_amigos(&porto)).collect();
    assert_eq!(porto.abre(Modo::Tempestade, None, false).err(), Some(Codigo::Lotado));
    assert!(porto.abre(Modo::Duelo, None, true).is_ok());
    drop(abertas);
}

#[tokio::test(start_paused = true)]
async fn comando_de_outro_modo_e_recusado() {
    let porto = Porto::default();
    let mut a = senta(&sozinho(&porto), 1, None).await.unwrap();
    for entrada in [Entrada::Atirar { casa: 3 }, Entrada::Desistir {}, Entrada::Mina { x: 0.0, z: 0.0 }] {
        a.manda(entrada).await;
        assert_eq!(a.ate("erro").await["codigo"], "fora_de_hora");
    }
    a.manda(Entrada::Fogo { giro: f32::NAN, alcance: 9.0 }).await;
    assert_eq!(a.ate("erro").await["codigo"], "mira_invalida");
}

/// Quanto custa uma sala cheia de bots: `cargo test --release custo -- --ignored --nocapture`.
#[tokio::test(start_paused = true)]
#[ignore = "só mede"]
async fn custo() {
    let porto = Porto::default();
    let mut pessoas = Vec::new();
    for sala in 0..ARENAS as u64 {
        let porta = com_amigos(&porto);
        for c in 0..5 {
            pessoas.push(senta(&porta, sala * 5 + c, None).await.unwrap());
        }
        pessoas.last().unwrap().manda(Entrada::Comecar {}).await;
    }
    let (antes, mut bytes, mut mensagens) = (std::time::Instant::now(), 0usize, 0usize);
    for _ in 0..600 {
        sleep(Duration::from_millis(100)).await;
        for p in &mut pessoas {
            while let Ok(t) = p.fila.try_recv() {
                bytes += t.len();
                mensagens += 1;
            }
        }
    }
    let gasto = antes.elapsed();
    println!(
        "{ARENAS} salas, 60 s de jogo: {gasto:?} de conta; {} bytes/s e {:.1} mensagens/s por pessoa",
        bytes / 60 / pessoas.len(),
        mensagens as f64 / 60.0 / pessoas.len() as f64
    );
}
