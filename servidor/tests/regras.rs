//! Frota, mão de cartas, geometria do mar e regras do turno, conforme `docs/protocolo.md`.

mod comum;

use comum::*;
use mare_cega::protocolo::{Codigo, Entrada, Jogada, Saida};
use mare_cega::regras::*;
use mare_cega::sorte::Sorte;
use serde_json::json;

// ── Frota ───────────────────────────────────────────────────────────

/// A regra do documento, escrita de novo: um de cada, dentro do mar, sem encostar.
fn vale(frota: &[Posto]) -> bool {
    if frota.len() != 5 || !FROTA.iter().all(|n| frota.iter().filter(|p| p.navio == *n).count() == 1) {
        return false;
    }
    let cabe = |p: &Posto| {
        let n = casas_tamanho(p.navio);
        p.casa < 100 && if p.horiz { p.casa % 10 + n <= 10 } else { p.casa / 10 + n <= 10 }
    };
    if !frota.iter().all(cabe) {
        return false;
    }
    (0..5).all(|a| {
        let perto: Vec<u8> = casas_de(&frota[a]).into_iter().flat_map(vizinhas).collect();
        (a + 1..5).all(|b| casas_de(&frota[b]).iter().all(|c| !perto.contains(c)))
    })
}

fn casas_tamanho(n: Navio) -> u8 {
    casas_de(&posto(n, 0, true)).len() as u8
}

fn troca(k: usize, p: Posto) -> Vec<Posto> {
    let mut frota = frota_a();
    frota[k] = p;
    frota
}

#[test]
fn frotas_de_teste_valem() {
    for frota in [frota_a(), frota_b()] {
        assert!(vale(&frota));
        assert!(frota_valida(&frota));
    }
}

#[test]
fn frota_nao_encosta_de_lado_na_ponta_nem_na_diagonal() {
    let casos = [
        ("lado", posto(Navio::Bote, 10, true)),
        ("ponta", posto(Navio::Bote, 5, true)),
        ("diagonal", posto(Navio::Bote, 15, true)),
        ("em cima", posto(Navio::Bote, 0, true)),
        ("cruzado", posto(Navio::Bote, 2, false)),
    ];
    for (nome, p) in casos {
        assert!(!frota_valida(&troca(4, p)), "{nome}");
    }
    // Uma casa de folga já basta.
    assert!(frota_valida(&troca(4, posto(Navio::Bote, 6, true))));
}

#[test]
fn frota_nao_sai_do_mar_nem_da_a_volta_na_borda() {
    for (casa, horiz) in [(99, true), (89, true), (9, true), (99, false), (90, false), (100, true), (255, false)] {
        assert!(!frota_valida(&troca(4, posto(Navio::Bote, casa, horiz))), "{casa} {horiz}");
    }
    // Deitado em 58 acabaria em 60, na linha de baixo.
    assert!(!frota_valida(&troca(2, posto(Navio::Corveta, 58, true))));
}

#[test]
fn todo_posto_possivel_e_julgado_como_o_documento() {
    for k in 0..5 {
        let navio = frota_a()[k].navio;
        for casa in 0..=255u8 {
            for horiz in [true, false] {
                let frota = troca(k, posto(navio, casa, horiz));
                assert_eq!(frota_valida(&frota), vale(&frota), "{navio:?} {casa} {horiz}");
            }
        }
    }
}

#[test]
fn frota_tem_um_de_cada() {
    assert!(!frota_valida(&troca(4, posto(Navio::Escuna, 80, true))), "repetido");
    assert!(!frota_valida(&frota_a()[..4]), "faltando");
    assert!(!frota_valida(&[]));
    let mut demais = frota_a();
    demais.push(posto(Navio::Bote, 88, true));
    assert!(!frota_valida(&demais), "sobrando");
}

#[test]
fn sorteio_de_frota_sempre_vale() {
    for semente in 0..2000 {
        let frota = sorteia_frota(&mut Sorte::com_semente(semente));
        assert!(vale(&frota), "semente {semente}: {frota:?}");
        assert!(frota_valida(&frota), "semente {semente}");
    }
}

// ── Mão ─────────────────────────────────────────────────────────────

fn tipo(c: Carta) -> u8 {
    use Carta::*;
    match c {
        Salva | Linha | Arpao | Carga => 0,
        Casco | Nevoa | Isca => 1,
        Sonar | Farol | Gaivota => 2,
        Tentaculo | Ressaca => 3,
    }
}

#[test]
fn mao_tem_tres_cartas_no_maximo_uma_por_tipo() {
    for a in CARTAS {
        for b in CARTAS {
            for c in CARTAS {
                let certo = tipo(a) != tipo(b) && tipo(a) != tipo(c) && tipo(b) != tipo(c);
                assert_eq!(cartas_validas(&[a, b, c]), certo, "{a:?} {b:?} {c:?}");
            }
        }
    }
    assert!(!cartas_validas(&[]));
    assert!(!cartas_validas(&[Carta::Salva, Carta::Casco]));
    assert!(!cartas_validas(&[Carta::Salva, Carta::Casco, Carta::Sonar, Carta::Ressaca]));
}

#[test]
fn sorteio_de_mao_sempre_vale_e_alcanca_as_doze() {
    let mut vistas = std::collections::HashSet::new();
    for semente in 0..2000 {
        let mao = sorteia_cartas(&mut Sorte::com_semente(semente));
        assert!(cartas_validas(&mao), "semente {semente}: {mao:?}");
        vistas.extend(mao);
    }
    assert_eq!(vistas.len(), 12);
}

// ── Geometria ───────────────────────────────────────────────────────

#[test]
fn segmento_nas_bordas() {
    assert_eq!(segmento(6, 4, true), Some(vec![6, 7, 8, 9]));
    assert_eq!(segmento(7, 4, true), None);
    assert_eq!(segmento(60, 4, false), Some(vec![60, 70, 80, 90]));
    assert_eq!(segmento(70, 4, false), None);
    assert_eq!(segmento(99, 1, true), Some(vec![99]));
    assert_eq!(segmento(100, 1, true), None);
}

#[test]
fn volta_e_bracos_nos_cantos_e_bordas() {
    assert_eq!(volta(0), vec![0, 1, 10, 11]);
    assert_eq!(volta(9), vec![8, 9, 18, 19]);
    assert_eq!(volta(90), vec![80, 81, 90, 91]);
    assert_eq!(volta(99), vec![88, 89, 98, 99]);
    assert_eq!(volta(50).len(), 6);
    assert_eq!(bracos(0), vec![1, 10]);
    assert_eq!(bracos(9), vec![8, 19]);
    assert_eq!(bracos(19), vec![9, 18, 29]);
    assert_eq!(bracos(20), vec![10, 21, 30]);
    assert_eq!(bracos(55), vec![45, 54, 56, 65]);
    for casa in 0..100 {
        assert_eq!(volta(casa), vizinhas(casa), "volta {casa}");
        assert_eq!(bracos(casa), cruz(casa), "braços {casa}");
    }
}

// ── Turno ───────────────────────────────────────────────────────────

/// O pedido é recusado, ninguém recebe nada e nada muda.
#[track_caller]
fn recusa(mesa: &mut Mesa, codigo: Codigo, pedido: impl FnOnce(&mut Mesa) -> Result<(), Codigo>) {
    let antes = (mesa.json[0].len(), mesa.json[1].len(), mesa.retrato(A), mesa.retrato(B), mesa.p.espera());
    assert_eq!(pedido(mesa), Err(codigo));
    let depois = (mesa.json[0].len(), mesa.json[1].len(), mesa.retrato(A), mesa.retrato(B), mesa.p.espera());
    assert_eq!(antes, depois, "o erro mudou alguma coisa");
}

const MAO: [Carta; 3] = [Carta::Salva, Carta::Casco, Carta::Sonar];

#[test]
fn fora_da_vez() {
    let mut mesa = Mesa::nova(&MAO, &MAO);
    assert_eq!(mesa.p.vez(), Some(A));
    recusa(&mut mesa, Codigo::ForaDeHora, |m| m.atira(B, 0));
    recusa(&mut mesa, Codigo::ForaDeHora, |m| m.joga(B, &Jogada::em(Carta::Sonar, 55)));
}

#[test]
fn com_bala_no_ar_ou_animacao_ninguem_age() {
    let mut mesa = Mesa::nova(&MAO, &MAO);
    mesa.atira(A, 99).unwrap();
    assert_eq!(mesa.p.vez(), None);
    for de in [A, B] {
        recusa(&mut mesa, Codigo::ForaDeHora, |m| m.atira(de, 50));
        recusa(&mut mesa, Codigo::ForaDeHora, |m| m.joga(de, &Jogada::em(Carta::Sonar, 55)));
    }
    mesa.avanca(); // a bala caiu; falta a animação
    assert_eq!(mesa.p.vez(), None);
    recusa(&mut mesa, Codigo::ForaDeHora, |m| m.atira(B, 50));
    mesa.roda();
    assert_eq!(mesa.p.vez(), Some(B));

    mesa.joga(B, &Jogada::em(Carta::Sonar, 55)).unwrap();
    recusa(&mut mesa, Codigo::ForaDeHora, |m| m.atira(B, 50));
}

#[test]
fn casa_repetida_ou_fora_do_mar() {
    let mut mesa = Mesa::nova(&MAO, &MAO);
    mesa.tiro(A, 99);
    mesa.tiro(B, 99);
    recusa(&mut mesa, Codigo::CasaInvalida, |m| m.atira(A, 99));
    for casa in [100, 101, 200, 255] {
        recusa(&mut mesa, Codigo::CasaInvalida, |m| m.atira(A, casa));
    }
}

#[test]
fn uma_carta_por_turno_e_cada_uma_uma_vez() {
    let mao = [Carta::Sonar, Carta::Ressaca, Carta::Nevoa];
    let mut mesa = Mesa::nova(&mao, &MAO);
    mesa.carta(A, Jogada::em(Carta::Sonar, 55));
    recusa(&mut mesa, Codigo::CartaIndisponivel, |m| m.joga(A, &Jogada::simples(Carta::Ressaca)));
    mesa.passa();
    mesa.passa();
    recusa(&mut mesa, Codigo::CartaIndisponivel, |m| m.joga(A, &Jogada::em(Carta::Sonar, 55)));
    mesa.carta(A, Jogada::simples(Carta::Ressaca));
}

#[test]
fn carta_que_nao_e_da_mao() {
    let mut mesa = Mesa::nova(&MAO, &MAO);
    recusa(&mut mesa, Codigo::CartaIndisponivel, |m| m.joga(A, &Jogada::simples(Carta::Farol)));
    recusa(&mut mesa, Codigo::CartaIndisponivel, |m| m.joga(A, &Jogada::em(Carta::Arpao, 0)));
}

#[test]
fn casco_nao_se_joga() {
    let mut mesa = Mesa::nova(&MAO, &MAO);
    recusa(&mut mesa, Codigo::CartaIndisponivel, |m| m.joga(A, &Jogada::simples(Carta::Casco)));
    recusa(&mut mesa, Codigo::Tarde, |m| m.defende(B, 1));
}

#[test]
fn cada_carta_aceita_so_os_campos_dela() {
    for carta in CARTAS.into_iter().filter(|c| *c != Carta::Casco) {
        let certos = match carta {
            Carta::Salva => (false, true, false),
            Carta::Linha => (true, false, true),
            Carta::Arpao | Carta::Carga | Carta::Sonar | Carta::Isca => (true, false, false),
            _ => (false, false, false),
        };
        for bits in 0..8 {
            let campos = (bits & 1 != 0, bits & 2 != 0, bits & 4 != 0);
            let jogada = Jogada {
                carta,
                casa: campos.0.then_some(55),
                casas: campos.1.then(|| vec![97, 98, 99]),
                horiz: campos.2.then_some(true),
            };
            let mut mesa = Mesa::nova(&[carta], &MAO);
            if campos == certos {
                assert_eq!(mesa.joga(A, &jogada), Ok(()), "{jogada:?}");
            } else {
                recusa(&mut mesa, Codigo::CasaInvalida, |m| m.joga(A, &jogada));
            }
        }
    }
}

#[test]
fn mensagem_do_cliente_com_campo_a_mais_ou_a_menos_nao_e_lida() {
    let ruins = [
        r#"{"t":"atirar"}"#,
        r#"{"t":"atirar","casa":1,"x":1}"#,
        r#"{"t":"atirar","casa":-1}"#,
        r#"{"t":"carta","casa":1}"#,
        r#"{"t":"carta","carta":"sonar","casa":11,"x":1}"#,
        r#"{"t":"defender"}"#,
        r#"{"t":"desistir","x":1}"#,
        r#"{"t":"revanche","x":1}"#,
        r#"{"t":"sair","x":1}"#,
        r#"{"t":"criar","modo":"duelo","x":1}"#,
        r#"{"t":"entrar"}"#,
        r#"{"t":"voltar","codigo":"A"}"#,
        r#"{"t":"pronto","frota":[{"navio":"bote","casa":0,"horiz":true,"x":1}],"cartas":[]}"#,
        r#"{"t":"pronto","frota":[{"navio":"bote","casa":0}],"cartas":[]}"#,
        r#"{"t":"voar"}"#,
        r#"{"casa":1}"#,
    ];
    for texto in ruins {
        assert!(serde_json::from_str::<Entrada>(texto).is_err(), "{texto}");
    }
}

#[test]
fn primeira_vez_da_batalha() {
    let mut mesa = Mesa::com([frota_a(), frota_a()], [&MAO, &MAO], 1, Some(60_000));
    let prazo = [("prazo_ms", json!(60_000))];
    assert_eq!(mesa.json[A], vec![com(vez("voce", 1), &prazo)]);
    assert_eq!(mesa.json[B], vec![com(vez("rival", 1), &prazo)]);
    mesa.limpa();
    mesa.passa();
    mesa.passa();
    assert_eq!(mesa.ultima(A, "vez"), com(vez("voce", 2), &prazo));
}

#[test]
fn tempo_esgotado_passa_a_vez_e_tres_seguidas_perdem() {
    let mut mesa = Mesa::nova(&MAO, &MAO);
    let estoura = |m: &mut Mesa| {
        m.p.estoura();
        m.colhe();
        m.roda();
    };
    estoura(&mut mesa);
    assert_eq!(mesa.p.vez(), Some(B));
    assert_eq!(mesa.ultima(A, "vez"), com(vez("rival", 1), &[("motivo", json!("tempo"))]));
    assert_eq!(mesa.ultima(B, "vez"), com(vez("voce", 1), &[("motivo", json!("tempo"))]));
    mesa.passa();
    assert_eq!(mesa.ultima(A, "vez")["motivo"], json!(null));
    estoura(&mut mesa); // A, segunda
    mesa.passa();
    assert!(!mesa.p.acabou());
    estoura(&mut mesa); // A, terceira
    assert!(mesa.p.acabou());
    let fim = mesa.ultima(A, "fim");
    assert_eq!((&fim["resultado"], &fim["motivo"]), (&json!("derrota"), &json!("tempo")));
    assert_eq!(mesa.ultima(B, "fim")["resultado"], json!("vitoria"));
}

#[test]
fn jogar_zera_a_conta_de_tempo_esgotado() {
    let mut mesa = Mesa::nova(&MAO, &MAO);
    for _ in 0..4 {
        mesa.p.estoura(); // A
        mesa.colhe();
        mesa.roda();
        mesa.passa(); // B
        mesa.p.estoura(); // A
        mesa.colhe();
        mesa.roda();
        mesa.passa(); // B
        mesa.passa(); // A joga e zera
        mesa.passa(); // B
    }
    assert!(!mesa.p.acabou());
}

/// Documento: o `vez` do retrato é "igual à mensagem `vez`".
#[test]
fn retrato_traz_a_mesma_vez_que_a_mensagem_inclusive_o_motivo() {
    let mut mesa = Mesa::nova(&MAO, &MAO);
    mesa.p.estoura();
    mesa.colhe();
    mesa.roda();
    let mut mensagem = mesa.ultima(B, "vez");
    mensagem.as_object_mut().unwrap().remove("t");
    assert_eq!(mesa.retrato(B)["vez"], mensagem);
}

#[test]
fn desistir_vale_em_qualquer_passo() {
    let mut mesa = Mesa::nova(&MAO, &MAO);
    mesa.atira(A, 99).unwrap();
    mesa.p.entrega(B, mare_cega::protocolo::MotivoFim::Desistencia);
    mesa.colhe();
    assert!(mesa.p.acabou());
    assert_eq!(mesa.p.espera(), None);
    assert_eq!(mesa.ultima(A, "fim")["resultado"], json!("vitoria"));
    assert_eq!(mesa.ultima(B, "fim")["motivo"], json!("desistencia"));
    recusa(&mut mesa, Codigo::ForaDeHora, |m| m.atira(A, 0));
    recusa(&mut mesa, Codigo::Tarde, |m| m.defende(B, 1));
}

#[test]
fn afundar_a_frota_acaba_e_cada_um_recebe_so_os_seus_numeros() {
    let mut mesa = Mesa::nova(&MAO, &MAO);
    let navios: Vec<u8> = frota_a().iter().flat_map(casas_de).collect();
    mesa.tiro(A, 99); // um erro, para a conta não ser igual
    mesa.tiro(B, 99);
    for &casa in &navios {
        mesa.tiro(A, casa);
        if !mesa.p.acabou() {
            mesa.passa();
        }
    }
    assert!(mesa.p.acabou());
    let fim = |r: &str, tiros: u32, acertos: u32| {
        json!({"t": "fim", "resultado": r, "motivo": "frota",
               "numeros": {"tiros": tiros, "acertos": acertos, "rodadas": 18}})
    };
    assert_eq!(mesa.ultima(A, "fim"), fim("vitoria", 18, 17));
    assert_eq!(mesa.ultima(B, "fim"), fim("derrota", 17, 0));
    // Depois do fim não há mais vez.
    assert_eq!(mesa.json[A].last(), Some(&fim("vitoria", 18, 17)));
}

#[test]
fn tempos_do_documento() {
    let mao = [Carta::Sonar, Carta::Salva];
    let mut mesa = Mesa::nova(&mao, &MAO);
    mesa.tiro(A, 99);
    // voo de 1700, mais a folga de 150 para o `defender`; água 1000.
    assert_eq!(mesa.esperas, vec![1850, 1000]);
    mesa.tiro(B, 0);
    assert_eq!(mesa.esperas[2..], [1850, 1200], "acerto");
    mesa.carta(A, Jogada::em(Carta::Sonar, 55));
    assert_eq!(mesa.esperas[4..], [1100, 1300], "carta e efeito");
    mesa.tiro(A, 80);
    mesa.tiro(B, 1);
    mesa.tiro(A, 81);
    assert_eq!(mesa.esperas.last(), Some(&3000), "fundo");
    mesa.tiro(B, 2);
    mesa.esperas.clear();
    mesa.carta(A, Jogada::salva(vec![96, 97, 98]));
    assert_eq!(mesa.esperas, vec![1100, 1350, 1000, 1350, 1000, 1350, 1000]);
    for m in &mesa.msgs[A] {
        if let Saida::Voo { ms, .. } = m {
            assert!(*ms == 1700 || *ms == 1200);
        }
    }
}
