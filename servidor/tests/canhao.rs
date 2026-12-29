//! O tiro de canhão: quem decide onde a bala cai é o servidor, e cada lado só recebe o que é dele.

mod comum;

use comum::*;
use mare_cega::canhao::{self, GIRO_MAX};
use mare_cega::mare::Mare;
use mare_cega::partida::Partida;
use mare_cega::protocolo::*;
use mare_cega::regras::Carta;
use mare_cega::sorte::Sorte;
use serde_json::{Value, json};

const SEM_CARTAS_DE_MIRA: [Carta; 3] = [Carta::Farol, Carta::Nevoa, Carta::Ressaca];

fn mesa(nivel: Nivel) -> Mesa {
    Mesa::canhao(nivel, &SEM_CARTAS_DE_MIRA, &SEM_CARTAS_DE_MIRA, 7)
}

fn tem(v: &Value, campo: &str) -> bool {
    v.as_object().expect("objeto").contains_key(campo)
}

// ── Qual comando vale em qual sala ──────────────────────────────────

#[test]
fn sala_comum_recusa_disparar_e_nada_muda() {
    let mut m = Mesa::nova(&SEM_CARTAS_DE_MIRA, &SEM_CARTAS_DE_MIRA);
    assert_eq!(m.dispara(A, 0.0, 0.5), Err(Codigo::ForaDeHora));
    assert!(m.novas(A).is_empty() && m.novas(B).is_empty());
    assert_eq!(m.p.vez(), Some(A));
}

#[test]
fn sala_de_canhao_recusa_atirar_e_nada_muda() {
    let mut m = mesa(Nivel::Calmaria);
    assert_eq!(m.atira(A, 99), Err(Codigo::ForaDeHora));
    assert!(m.novas(A).is_empty() && m.novas(B).is_empty());
    assert_eq!(m.p.vez(), Some(A));
}

#[test]
fn so_dispara_quem_tem_a_vez() {
    let mut m = mesa(Nivel::Calmaria);
    assert_eq!(m.dispara(B, 0.0, 0.5), Err(Codigo::ForaDeHora));
    m.dispara(A, 0.0, 0.5).unwrap();
    // Com a bala no ar ninguém dispara.
    assert_eq!(m.dispara(A, 0.0, 0.5), Err(Codigo::ForaDeHora));
    assert_eq!(m.dispara(B, 0.0, 0.5), Err(Codigo::ForaDeHora));
}

#[test]
fn mira_que_o_canhao_nao_alcanca_e_recusada() {
    let mut m = mesa(Nivel::Ressaca);
    for (giro, forca) in [
        (0.9, 0.5),
        (-0.9, 0.5),
        (0.0, -0.01),
        (0.0, 1.01),
        (f32::NAN, 0.5),
        (0.0, f32::NAN),
        (f32::INFINITY, 0.5),
        (0.0, f32::INFINITY),
    ] {
        assert_eq!(m.dispara(A, giro, forca), Err(Codigo::MiraInvalida), "giro {giro}, força {forca}");
    }
    assert!(m.novas(A).is_empty() && m.novas(B).is_empty());
    // Os extremos valem.
    assert_eq!(m.dispara(A, GIRO_MAX as f32, 1.0), Ok(()));
}

// ── O que cada lado recebe ──────────────────────────────────────────

#[test]
fn a_vez_traz_o_vento_so_em_sala_de_canhao() {
    let comum = Mesa::nova(&SEM_CARTAS_DE_MIRA, &SEM_CARTAS_DE_MIRA);
    assert!(!tem(&comum.ultima(A, "vez"), "vento"));
    assert!(!tem(&comum.retrato(A)["vez"], "vento"));

    for (nivel, de, ate) in [(Nivel::Calmaria, 0.0, 0.0), (Nivel::Ressaca, 1.6, 4.4), (Nivel::Tormenta, 4.2, 7.4)] {
        let m = mesa(nivel);
        let (a, b) = (m.ultima(A, "vez"), m.ultima(B, "vez"));
        // O vento é o mesmo para os dois: não é segredo de ninguém.
        assert_eq!(a["vento"], b["vento"]);
        assert_eq!(m.retrato(A)["vez"]["vento"], a["vento"]);
        let (x, z) = m.vento(A);
        assert!((de - 1e-4..=ate + 1e-4).contains(&x.hypot(z)), "{nivel:?}: {x}, {z}");
    }
}

#[test]
fn so_quem_disparou_recebe_a_bala() {
    let mut m = mesa(Nivel::Tormenta);
    m.aponta_e_dispara(A, 55);
    let (dele, do_dono) = (m.ultima(A, "voo"), m.ultima(B, "voo"));
    assert!(!tem(&do_dono, "bala"), "{do_dono}");
    let bala = &dele["bala"];
    for campo in ["giro", "elev", "vel"] {
        assert!(bala[campo].is_number(), "{bala}");
    }
    assert!(bala["vento"]["x"].is_number() && bala["vento"]["z"].is_number());
    // Fora a bala, os dois recebem o mesmo voo.
    assert_eq!((&dele["tiro"], &dele["casa"], &dele["ms"]), (&do_dono["tiro"], &do_dono["casa"], &do_dono["ms"]));
    assert_eq!((&dele["quem"], &do_dono["quem"]), (&json!("voce"), &json!("rival")));
}

#[test]
fn a_bala_cai_onde_a_conta_diz_e_o_voo_dura_o_que_ela_diz() {
    for semente in 0..40 {
        let mut m = Mesa::canhao(Nivel::Tormenta, &SEM_CARTAS_DE_MIRA, &SEM_CARTAS_DE_MIRA, semente);
        m.dispara(A, (semente as f32 - 20.0) / 30.0, semente as f32 / 39.0).unwrap();
        let voo = m.ultima(A, "voo");
        let n = |v: &Value| v.as_f64().expect("número");
        let bala = &voo["bala"];
        let vento = (n(&bala["vento"]["x"]), n(&bala["vento"]["z"]));
        let pouso = canhao::voa(n(&bala["giro"]), n(&bala["elev"]), n(&bala["vel"]), vento);
        assert_eq!(voo["casa"], json!(pouso.casa()), "semente {semente}");
        assert_eq!(voo["ms"], json!(pouso.ms()));
        assert_eq!(m.p.espera(), Some(pouso.ms() + 150));
        assert!((canhao::VOO_MIN_MS..=canhao::VOO_MAX_MS).contains(&pouso.ms()));
    }
}

#[test]
fn cartas_de_ataque_seguem_certeiras_e_sem_bala() {
    let mao = [Carta::Salva, Carta::Casco, Carta::Sonar];
    let mut m = Mesa::canhao(Nivel::Tormenta, &mao, &SEM_CARTAS_DE_MIRA, 3);
    m.carta(A, Jogada::salva(vec![99, 98, 97]));
    for lado in [A, B] {
        let voos = m.de_tipo(lado, "voo");
        assert_eq!(voos.iter().map(|v| v["casa"].clone()).collect::<Vec<_>>(), [json!(99), json!(98), json!(97)]);
        assert!(voos.iter().all(|v| !tem(v, "bala") && v["ms"] == 1200));
    }
}

// ── Bala perdida ────────────────────────────────────────────────────

#[test]
fn bala_fora_do_mar_perde_o_tiro() {
    let mut m = mesa(Nivel::Calmaria);
    m.bala_fora(A);
    for (lado, quem) in [(A, "voce"), (B, "rival")] {
        assert_eq!(m.ultima(lado, "voo")["casa"], json!(null));
        let tiro = m.ultima(lado, "tiro");
        assert_eq!(
            tiro,
            json!({"t": "tiro", "tiro": 1, "quem": quem, "casa": null, "resultado": "fora",
                   "navio": null, "posto": null, "ms": 1000})
        );
    }
    // Nada mudou em mar nenhum, e a vez passou.
    assert_eq!(m.retrato(A)["mar_rival"], json!([]));
    assert_eq!(m.retrato(B)["seu_mar"], json!([]));
    assert_eq!(m.p.vez(), Some(B));
}

#[test]
fn bala_em_casa_ja_atirada_se_perde() {
    let mut m = mesa(Nivel::Calmaria);
    assert_eq!(m.canhonada(A, 99)["resultado"], "agua");
    m.bala_fora(B);
    m.limpa();
    let tiro = m.canhonada(A, 99);
    assert_eq!((&tiro["resultado"], &tiro["casa"], &tiro["ms"]), (&json!("repetida"), &json!(99), &json!(1000)));
    let do_dono = m.ultima(B, "tiro");
    assert_eq!((&do_dono["resultado"], &do_dono["casa"]), (&json!("repetida"), &json!(99)));
    // A casa segue como estava, e a vez passou.
    assert_eq!(m.no_mar_rival(A, 99).as_deref(), Some("agua"));
    assert_eq!(m.retrato(A)["mar_rival"].as_array().unwrap().len(), 1);
    assert_eq!(m.p.vez(), Some(B));
}

#[test]
fn nao_se_gasta_o_casco_com_bala_perdida() {
    let mao_b = [Carta::Casco, Carta::Farol, Carta::Ressaca];
    let mut m = Mesa::canhao(Nivel::Calmaria, &SEM_CARTAS_DE_MIRA, &mao_b, 7);
    m.dispara(A, 0.74, 0.0).unwrap();
    assert_eq!(m.defende(B, m.voo()), Err(Codigo::CasaInvalida));
    m.roda();
    assert_eq!(m.ultima(A, "tiro")["resultado"], "fora");
    assert_eq!(m.retrato(B)["cartas"][0], json!({"carta": "casco", "usada": false}));

    // Contra bala que vai cair numa casa nova, o casco vale como sempre.
    m.bala_fora(B);
    m.aponta_e_dispara(A, 0);
    assert_eq!(m.defende(B, m.voo()), Ok(()));
    m.roda();
    assert_eq!(m.ultima(A, "tiro")["resultado"], "defendido");
    assert_eq!(m.no_mar_rival(A, 0), None);
}

// ── Acertar ─────────────────────────────────────────────────────────

#[test]
fn o_canhao_acerta_afunda_e_vence() {
    let mut m = mesa(Nivel::Calmaria);
    let acerto = m.canhonada(A, 80);
    assert_eq!(
        (&acerto["resultado"], &acerto["navio"], &acerto["posto"]),
        (&json!("acerto"), &json!(null), &json!(null))
    );
    assert_eq!(m.ultima(B, "tiro")["navio"], "bote");
    m.bala_fora(B);
    let fundo = m.canhonada(A, 81);
    assert_eq!((&fundo["resultado"], &fundo["navio"]), (&json!("fundo"), &json!("bote")));
    assert_eq!(fundo["posto"], json!({"navio": "bote", "casa": 80, "horiz": true}));

    // O resto da frota, casa por casa. Se a bala escapar da casa, tenta de novo.
    let casas: Vec<u8> = frota_a().iter().flat_map(casas_de).filter(|c| *c < 80).collect();
    for casa in casas {
        while m.no_mar_rival(A, casa).is_none() {
            m.bala_fora(B);
            m.canhonada(A, casa);
        }
    }
    let fim = m.ultima(A, "fim");
    assert_eq!((&fim["resultado"], &fim["motivo"]), (&json!("vitoria"), &json!("frota")));
    assert_eq!(m.ultima(B, "fim")["resultado"], "derrota");
}

#[test]
fn o_arpao_segue_com_o_canhao_e_acaba_na_bala_perdida() {
    let mao = [Carta::Arpao, Carta::Casco, Carta::Sonar];
    let mut m = Mesa::canhao(Nivel::Calmaria, &mao, &SEM_CARTAS_DE_MIRA, 7);
    // A carta é certeira; os tiros extras são de canhão.
    m.carta(A, Jogada::em(Carta::Arpao, 0));
    let vez = m.ultima(A, "vez");
    assert_eq!((&vez["quem"], &vez["arpao"]), (&json!("voce"), &json!(2)));
    assert_eq!(m.atira(A, 1), Err(Codigo::ForaDeHora));
    assert_eq!(m.canhonada(A, 1)["resultado"], "acerto");
    let vez = m.ultima(A, "vez");
    assert_eq!((&vez["quem"], &vez["arpao"]), (&json!("voce"), &json!(1)));
    m.bala_fora(A);
    let vez = m.ultima(A, "vez");
    assert_eq!((&vez["quem"], &vez["arpao"]), (&json!("rival"), &json!(0)));
}

#[test]
fn na_nevoa_o_canhao_tambem_atira_as_cegas() {
    let mao_b = [Carta::Nevoa, Carta::Farol, Carta::Ressaca];
    let mut m = Mesa::canhao(Nivel::Calmaria, &SEM_CARTAS_DE_MIRA, &mao_b, 7);
    m.bala_fora(A);
    m.carta(B, Jogada::simples(Carta::Nevoa));
    m.bala_fora(B);
    let tiro = m.canhonada(A, 0);
    assert_eq!((&tiro["resultado"], &tiro["navio"]), (&json!("nevoa"), &json!(null)));
    assert_eq!(m.ultima(B, "tiro")["resultado"], "acerto");
    // Repetir a casa escondida não conta o que há nela.
    m.bala_fora(B);
    let tiro = m.canhonada(A, 0);
    assert_eq!(tiro["resultado"], "repetida");
}

// ── A Maré ao canhão ────────────────────────────────────────────────

/// Maré contra Maré, as duas ao canhão. Devolve os tiros de quem venceu.
fn mares_ao_canhao(nivel: Nivel, semente: u64) -> u32 {
    let mut mares =
        [Mare::nova(nivel, Sorte::com_semente(semente)), Mare::nova(nivel, Sorte::com_semente(semente + 1))];
    let [a, b] = &mut mares;
    let prontos = [a.prepara(), b.prepara()];
    let mut p = Partida::nova(prontos, A, None, Sorte::com_semente(semente + 2)).com_canhao(nivel);
    p.comeca();
    for _ in 0..40_000 {
        for (lado, saida) in std::mem::take(&mut p.saidas) {
            mares[lado].recebe(&saida);
            match saida {
                Saida::Voo { quem: Quem::Rival, tiro, casa: Some(casa), .. } if mares[lado].defende(casa) => {
                    assert_eq!(p.defende(lado, tiro), Ok(()), "defesa recusada ({nivel:?}, semente {semente})");
                }
                Saida::Voo { quem: Quem::Rival, bala, .. } => assert!(bala.is_none()),
                Saida::Fim { resultado: Desfecho::Vitoria, motivo, numeros } => {
                    assert_eq!(motivo, MotivoFim::Frota);
                    return numeros.tiros;
                }
                _ => {}
            }
        }
        let Some(lado) = p.vez() else {
            p.avanca();
            continue;
        };
        let jogada = mares[lado].joga();
        let feito = match &jogada {
            Entrada::Disparar { giro, forca } => p.dispara(lado, *giro, *forca),
            Entrada::Carta(j) => p.joga(lado, j),
            outra => panic!("jogada estranha em sala de canhão: {outra:?}"),
        };
        assert_eq!(feito, Ok(()), "recusada: {jogada:?} ({nivel:?}, semente {semente})");
    }
    panic!("a partida não acabou ({nivel:?}, semente {semente})");
}

#[test]
fn a_mare_joga_partidas_inteiras_ao_canhao() {
    let mut medias = Vec::new();
    for nivel in [Nivel::Calmaria, Nivel::Ressaca, Nivel::Tormenta] {
        let tiros: Vec<u32> = (0..12).map(|k| mares_ao_canhao(nivel, 100 + k * 3)).collect();
        // Com a mão tremendo ela demora mais que no tiro certeiro, mas não se perde.
        assert!(tiros.iter().all(|&t| (17..400).contains(&t)), "{nivel:?}: {tiros:?}");
        medias.push(tiros.iter().sum::<u32>() as f64 / tiros.len() as f64);
    }
    eprintln!("tiros até vencer, em média: {medias:?}");
}

#[test]
fn a_mare_nao_trava_se_a_jogada_dela_for_recusada() {
    let mut p = Partida::nova(
        [(frota_a(), SEM_CARTAS_DE_MIRA.to_vec()), (frota_a(), SEM_CARTAS_DE_MIRA.to_vec())],
        A,
        None,
        Sorte::com_semente(1),
    )
    .com_canhao(Nivel::Ressaca);
    p.comeca();
    assert!(!p.atira_onde_der(B), "fora da vez não atira");
    assert!(p.atira_onde_der(A));
    assert_eq!(p.vez(), None);
}
