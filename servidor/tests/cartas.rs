//! Uma seção por carta: efeito, gasto do turno, bordas e regras finas de `docs/protocolo.md`.

mod comum;

use comum::*;
use mare_cega::partida::Lado;
use mare_cega::protocolo::{Codigo, Jogada};
use mare_cega::regras::{Carta, Navio};
use serde_json::{Value, json};

/// Mão do lado que não está sendo testado.
const OUTRA: [Carta; 1] = [Carta::Ressaca];

fn casas(v: &Value) -> Vec<u8> {
    v.as_array().expect("lista").iter().map(|c| c.as_u64().expect("casa") as u8).collect()
}

/// Casas dos voos que o lado viu, na ordem.
fn voos(mesa: &Mesa, lado: Lado) -> Vec<u8> {
    mesa.de_tipo(lado, "voo").iter().map(|v| v["casa"].as_u64().unwrap() as u8).collect()
}

fn resultados(mesa: &Mesa, lado: Lado) -> Vec<String> {
    mesa.de_tipo(lado, "tiro").iter().map(|v| v["resultado"].as_str().unwrap().to_owned()).collect()
}

/// Turno de A, carta, e depois um tiro qualquer se a carta não gastou o turno.
fn gasta_o_turno(mao: Carta, jogada: Jogada) -> bool {
    let mut mesa = Mesa::nova(&[mao], &OUTRA);
    mesa.carta(A, jogada);
    mesa.p.vez() != Some(A)
}

/// Atira em quantas casas faltarem até a condição, passando a vez de B.
fn a_atira_em(mesa: &mut Mesa, alvos: &[u8]) {
    for &casa in alvos {
        mesa.tiro(A, casa);
        if !mesa.p.acabou() {
            mesa.passa();
        }
    }
}

#[test]
fn so_ataque_e_farol_gastam_o_turno() {
    let casos = [
        (Jogada::salva(vec![97, 98, 99]), true),
        (Jogada::linha(90, true), true),
        (Jogada::em(Carta::Arpao, 99), true),
        (Jogada::em(Carta::Carga, 99), true),
        (Jogada::simples(Carta::Farol), true),
        (Jogada::simples(Carta::Nevoa), false),
        (Jogada::em(Carta::Isca, 99), false),
        (Jogada::em(Carta::Sonar, 55), false),
        (Jogada::simples(Carta::Gaivota), false),
        (Jogada::simples(Carta::Tentaculo), false),
        (Jogada::simples(Carta::Ressaca), false),
    ];
    for (jogada, gasta) in casos {
        assert_eq!(gasta_o_turno(jogada.carta, jogada.clone()), gasta, "{:?}", jogada.carta);
    }
}

mod salva {
    use super::*;

    #[test]
    fn tres_balas_na_ordem_pedida() {
        let mut mesa = Mesa::nova(&[Carta::Salva], &OUTRA);
        mesa.carta(A, Jogada::salva(vec![55, 0, 99]));
        assert_eq!(voos(&mesa, A), vec![55, 0, 99]);
        assert_eq!(voos(&mesa, B), vec![55, 0, 99]);
        assert_eq!(resultados(&mesa, A), vec!["agua", "acerto", "agua"]);
        assert_eq!(mesa.p.vez(), Some(B));
    }

    #[test]
    fn pede_tres_casas_distintas_e_nao_atiradas() {
        let mut mesa = Mesa::nova(&[Carta::Salva], &OUTRA);
        mesa.tiro(A, 99);
        mesa.passa();
        let ruins = [vec![], vec![1], vec![1, 2], vec![1, 2, 3, 4], vec![1, 1, 2], vec![1, 2, 99], vec![1, 2, 100]];
        for lista in ruins {
            assert_eq!(mesa.joga(A, &Jogada::salva(lista.clone())), Err(Codigo::CasaInvalida), "{lista:?}");
        }
        mesa.carta(A, Jogada::salva(vec![1, 2, 3]));
    }

    #[test]
    fn com_menos_de_tres_casas_livres_leva_todas_as_livres() {
        let mut mesa = Mesa::nova(&[Carta::Salva], &OUTRA);
        // Sobram as duas casas do bote: a batalha ainda não acabou.
        let alvos: Vec<u8> = (0..100).filter(|c| *c != 80 && *c != 81).collect();
        for (k, casa) in alvos.into_iter().enumerate() {
            mesa.tiro(A, casa);
            // B só tem 83 casas de água: deixa o tempo correr em dois turnos de cada três.
            if k % 3 == 2 {
                mesa.passa();
            } else {
                mesa.p.estoura();
                mesa.colhe();
                mesa.roda();
            }
        }
        assert!(!mesa.p.acabou());
        assert_eq!(mesa.joga(A, &Jogada::salva(vec![80])), Err(Codigo::CasaInvalida));
        assert_eq!(mesa.joga(A, &Jogada::salva(vec![80, 81, 80])), Err(Codigo::CasaInvalida));
        mesa.carta(A, Jogada::salva(vec![80, 81]));
        assert!(mesa.p.acabou());
    }

    #[test]
    fn a_batalha_acaba_no_meio_e_o_resto_nao_sai() {
        let mut mesa = Mesa::nova(&[Carta::Salva], &OUTRA);
        let navios: Vec<u8> = frota_a().iter().flat_map(casas_de).collect();
        a_atira_em(&mut mesa, &navios[..16]);
        mesa.limpa();
        mesa.carta(A, Jogada::salva(vec![navios[16], 98, 97]));
        assert!(mesa.p.acabou());
        let tipos: Vec<Value> = mesa.novas(A).iter().map(|m| m["t"].clone()).collect();
        assert_eq!(tipos, ["carta", "voo", "tiro", "fim"].map(Value::from));
    }

    #[test]
    fn o_casco_segura_so_a_bala_do_numero_dito() {
        let mut mesa = Mesa::nova(&[Carta::Salva], &[Carta::Casco]);
        mesa.joga(A, &Jogada::salva(vec![0, 1, 2])).unwrap();
        mesa.avanca(); // primeira bala no ar
        mesa.avanca();
        mesa.avanca(); // segunda bala no ar
        mesa.avanca(); // caiu
        mesa.avanca(); // terceira bala no ar
        assert_eq!(mesa.defende(B, mesa.voo() - 1), Err(Codigo::Tarde));
        mesa.defende(B, mesa.voo()).unwrap();
        mesa.roda();
        assert_eq!(resultados(&mesa, A), vec!["acerto", "acerto", "defendido"]);
    }
}

mod linha {
    use super::*;

    #[test]
    fn quatro_casas_deitada_ou_em_pe() {
        for (horiz, esperado) in [(true, [50, 51, 52, 53]), (false, [50, 60, 70, 80])] {
            let mut mesa = Mesa::nova(&[Carta::Linha], &OUTRA);
            mesa.carta(A, Jogada::linha(50, horiz));
            assert_eq!(voos(&mesa, B), esperado);
            assert_eq!(mesa.p.vez(), Some(B));
        }
    }

    #[test]
    fn as_quatro_tem_de_caber_no_mar() {
        for casa in 0..=255u8 {
            for horiz in [true, false] {
                let cabe = casa < 100 && if horiz { casa % 10 <= 6 } else { casa / 10 <= 6 };
                let mut mesa = Mesa::nova(&[Carta::Linha], &OUTRA);
                let r = mesa.joga(A, &Jogada::linha(casa, horiz));
                assert_eq!(r.is_ok(), cabe, "{casa} {horiz}");
            }
        }
    }

    #[test]
    fn pula_as_atiradas_inclusive_a_ponta() {
        let mut mesa = Mesa::nova(&[Carta::Linha], &OUTRA);
        a_atira_em(&mut mesa, &[50, 52]);
        mesa.limpa();
        mesa.carta(A, Jogada::linha(50, true));
        assert!(voos(&mesa, B).ends_with(&[51, 53]));
        assert_eq!(voos(&mesa, B).len(), 6, "quatro tiros de preparo e só dois da Linha");
    }

    #[test]
    fn precisa_de_pelo_menos_uma_livre() {
        let mut mesa = Mesa::nova(&[Carta::Linha], &OUTRA);
        a_atira_em(&mut mesa, &[50, 51, 52, 53]);
        assert_eq!(mesa.joga(A, &Jogada::linha(50, true)), Err(Codigo::CasaInvalida));
        mesa.carta(A, Jogada::linha(51, true));
        assert_eq!(voos(&mesa, A).last(), Some(&54));
    }
}

mod arpao {
    use super::*;

    fn mesa() -> Mesa {
        Mesa::nova(&[Carta::Arpao, Carta::Sonar], &OUTRA)
    }

    fn extras(mesa: &Mesa) -> (Option<Lado>, u64) {
        (mesa.p.vez(), mesa.ultima(A, "vez")["arpao"].as_u64().unwrap())
    }

    #[test]
    fn agua_encerra() {
        let mut m = mesa();
        m.carta(A, Jogada::em(Carta::Arpao, 99));
        assert_eq!(m.p.vez(), Some(B));
    }

    #[test]
    fn acerto_da_ate_dois_extras() {
        let mut m = mesa();
        m.carta(A, Jogada::em(Carta::Arpao, 0));
        assert_eq!(extras(&m), (Some(A), 2));
        assert_eq!(m.ultima(A, "vez")["tiros"], json!(0));
        assert_eq!(m.joga(A, &Jogada::em(Carta::Sonar, 55)), Err(Codigo::CartaIndisponivel));
        m.tiro(A, 1);
        assert_eq!(extras(&m), (Some(A), 1));
        m.tiro(A, 2);
        assert_eq!(m.p.vez(), Some(B), "o terceiro acerto não dá outro tiro");
    }

    #[test]
    fn agua_num_extra_encerra() {
        let mut m = mesa();
        m.carta(A, Jogada::em(Carta::Arpao, 0));
        m.tiro(A, 99);
        assert_eq!(m.p.vez(), Some(B));
    }

    #[test]
    fn afundar_tambem_da_extra() {
        let mut m = mesa();
        a_atira_em(&mut m, &[80]);
        m.carta(A, Jogada::em(Carta::Arpao, 81));
        assert_eq!(m.ultima(A, "tiro")["resultado"], json!("fundo"));
        assert_eq!(extras(&m), (Some(A), 2));
    }

    #[test]
    fn defendido_encerra_no_primeiro_e_no_extra() {
        for defende_no in [1, 2] {
            let mut m = Mesa::nova(&[Carta::Arpao], &[Carta::Casco]);
            m.joga(A, &Jogada::em(Carta::Arpao, 0)).unwrap();
            m.avanca(); // a bala sai
            if defende_no == 2 {
                m.roda();
                m.atira(A, 1).unwrap();
            }
            m.defende(B, m.voo()).unwrap();
            m.roda();
            assert_eq!(m.ultima(A, "tiro")["resultado"], json!("defendido"));
            assert_eq!(m.p.vez(), Some(B), "defendido no tiro {defende_no}");
        }
    }

    #[test]
    fn na_nevoa_nao_da_extra_mesmo_acertando() {
        let mut m = Mesa::nova(&[Carta::Arpao], &[Carta::Nevoa]);
        m.passa();
        m.carta(B, Jogada::simples(Carta::Nevoa));
        m.passa();
        m.carta(A, Jogada::em(Carta::Arpao, 0));
        assert_eq!(m.ultima(A, "tiro")["resultado"], json!("nevoa"));
        assert_eq!(m.p.vez(), Some(B));
    }

    #[test]
    fn na_isca_da_extra() {
        let mut m = Mesa::nova(&[Carta::Arpao], &[Carta::Isca]);
        m.passa();
        m.carta(B, Jogada::em(Carta::Isca, 55));
        m.passa();
        m.carta(A, Jogada::em(Carta::Arpao, 55));
        assert_eq!(m.ultima(A, "tiro")["resultado"], json!("acerto"));
        assert_eq!(extras(&m), (Some(A), 2));
    }
}

mod carga {
    use super::*;

    fn leitura(mesa: &Mesa) -> (Vec<u8>, Value) {
        let c = mesa.ultima(A, "carga");
        (casas(&c["casas"]), c["cascos"].clone())
    }

    #[test]
    fn conta_navio_nos_bracos() {
        let mut m = Mesa::nova(&[Carta::Carga], &OUTRA);
        m.carta(A, Jogada::em(Carta::Carga, 11));
        // 1 é do galeão; 10, 12 e 21 (fragata) completam a cruz.
        assert_eq!(leitura(&m), (vec![1, 10, 12, 21], json!(2)));
        assert_eq!(m.p.vez(), Some(B));
    }

    #[test]
    fn a_casa_do_meio_nao_entra_na_conta_e_no_canto_sao_dois_bracos() {
        let mut m = Mesa::nova(&[Carta::Carga], &OUTRA);
        m.carta(A, Jogada::em(Carta::Carga, 0));
        assert_eq!(leitura(&m), (vec![1, 10], json!(1)));
    }

    #[test]
    fn braco_ja_atirado_fica_fora() {
        let mut m = Mesa::nova(&[Carta::Carga], &OUTRA);
        a_atira_em(&mut m, &[1, 10]);
        m.carta(A, Jogada::em(Carta::Carga, 11));
        assert_eq!(leitura(&m), (vec![12, 21], json!(1)));
    }

    #[test]
    fn a_isca_nao_conta() {
        let mut m = Mesa::nova(&[Carta::Carga], &[Carta::Isca]);
        m.passa();
        m.carta(B, Jogada::em(Carta::Isca, 54));
        m.passa();
        m.carta(A, Jogada::em(Carta::Carga, 55));
        assert_eq!(leitura(&m), (vec![45, 54, 56, 65], json!(0)));
    }

    #[test]
    fn na_nevoa_a_leitura_fica_presa_e_sai_quando_ela_abre() {
        let mut m = Mesa::nova(&[Carta::Carga], &[Carta::Nevoa]);
        m.passa();
        m.carta(B, Jogada::simples(Carta::Nevoa));
        m.passa();
        m.carta(A, Jogada::em(Carta::Carga, 11));
        assert_eq!(leitura(&m), (vec![1, 10, 12, 21], json!(null)));
        assert_eq!(m.retrato(A)["pistas"][0]["cascos"], json!(null));
        m.passa(); // B
        m.passa(); // A: segundo turno, a névoa abre
        let abriu = m.ultima(A, "nevoa_abriu");
        assert_eq!(abriu["cargas"], json!([{"casa": 11, "cascos": 2}]));
        assert_eq!(m.retrato(A)["pistas"][0]["cascos"], json!(2));
        assert_eq!(m.ultima(B, "nevoa_abriu")["cargas"], json!([]));
    }

    #[test]
    fn a_casa_do_meio_tem_de_estar_livre() {
        let mut m = Mesa::nova(&[Carta::Carga], &OUTRA);
        a_atira_em(&mut m, &[55]);
        assert_eq!(m.joga(A, &Jogada::em(Carta::Carga, 55)), Err(Codigo::CasaInvalida));
        assert_eq!(m.joga(A, &Jogada::em(Carta::Carga, 100)), Err(Codigo::CasaInvalida));
    }
}

mod casco {
    use super::*;

    fn no_ar(casa: u8) -> Mesa {
        let mut m = Mesa::nova(&[Carta::Casco, Carta::Sonar], &[Carta::Casco]);
        m.atira(A, casa).unwrap();
        m
    }

    #[test]
    fn segura_o_tiro_e_a_casa_pode_ser_atirada_de_novo() {
        let mut m = no_ar(0);
        m.defende(B, 1).unwrap();
        m.roda();
        assert_eq!(resultados(&m, A), vec!["defendido"]);
        assert_eq!(resultados(&m, B), vec!["defendido"]);
        assert_eq!(m.no_mar_rival(A, 0), None);
        assert_eq!(m.no_seu_mar(B, 0), None);
        m.passa();
        m.tiro(A, 0);
        assert_eq!(m.ultima(A, "tiro")["resultado"], json!("acerto"));
    }

    #[test]
    fn so_com_o_numero_do_voo_certo() {
        let mut m = no_ar(0);
        for numero in [0, 2, 999] {
            assert_eq!(m.defende(B, numero), Err(Codigo::Tarde));
        }
        m.defende(B, 1).unwrap();
    }

    #[test]
    fn so_o_dono_do_mar() {
        let mut m = no_ar(0);
        assert!(m.defende(A, 1).is_err());
        m.roda();
        assert_eq!(resultados(&m, A), vec!["acerto"]);
        let cartas = m.retrato(A)["cartas"].clone();
        assert_eq!(cartas[0], json!({"carta": "casco", "usada": false}));
    }

    #[test]
    fn tarde_demais_depois_que_a_bala_cai() {
        let mut m = no_ar(0);
        m.avanca();
        assert_eq!(m.defende(B, 1), Err(Codigo::Tarde));
        m.roda();
        assert_eq!(m.defende(B, 1), Err(Codigo::Tarde));
    }

    #[test]
    fn so_vale_uma_vez_e_precisa_ter_a_carta() {
        let mut m = no_ar(0);
        m.defende(B, 1).unwrap();
        m.roda();
        m.passa();
        m.atira(A, 0).unwrap();
        assert_eq!(m.defende(B, m.voo()), Err(Codigo::CartaIndisponivel));

        let mut sem = Mesa::nova(&OUTRA, &OUTRA);
        sem.atira(A, 0).unwrap();
        assert_eq!(sem.defende(B, 1), Err(Codigo::CartaIndisponivel));
    }

    #[test]
    fn o_tentaculo_trava_e_depois_solta() {
        let mut m = Mesa::nova(&[Carta::Tentaculo], &[Carta::Casco]);
        m.carta(A, Jogada::simples(Carta::Tentaculo));
        // O turno em que o tentáculo saiu e os dois seguintes de A.
        for k in 0..3 {
            let casa = m.agua(A, &[]);
            m.atira(A, casa).unwrap();
            assert_eq!(m.defende(B, m.voo()), Err(Codigo::CartaIndisponivel), "turno {k}");
            m.roda();
            m.passa(); // B
        }
        m.atira(A, 0).unwrap();
        m.defende(B, m.voo()).unwrap();
    }

    #[test]
    fn um_tiro_defendido_nao_afunda_nem_acaba() {
        let mut m = Mesa::nova(&OUTRA, &[Carta::Casco]);
        let navios: Vec<u8> = frota_a().iter().flat_map(casas_de).collect();
        a_atira_em(&mut m, &navios[..16]);
        m.atira(A, navios[16]).unwrap();
        m.defende(B, m.voo()).unwrap();
        m.roda();
        assert!(!m.p.acabou());
        assert_eq!(m.retrato(B)["frota"][4]["afundado"], json!(false));
    }
}

mod nevoa {
    use super::*;

    /// A passa, B levanta a névoa e passa. Vez de A, com a névoa de B valendo.
    fn mesa(mao_a: &[Carta]) -> Mesa {
        let mut m = Mesa::nova(mao_a, &[Carta::Nevoa, Carta::Casco]);
        m.passa();
        m.carta(B, Jogada::simples(Carta::Nevoa));
        m.passa();
        m.limpa();
        m
    }

    fn contadores(m: &Mesa) -> (u64, u64) {
        let de = |lado, campo: &str| m.ultima(lado, "vez")[campo].as_u64().unwrap();
        (de(A, "rival_nevoa"), de(B, "sua_nevoa"))
    }

    #[test]
    fn dura_dois_turnos_inteiros_do_rival() {
        let mut m = mesa(&OUTRA);
        assert_eq!(contadores(&m), (2, 2));
        m.tiro(A, 0);
        assert_eq!(contadores(&m), (1, 1));
        assert!(m.de_tipo(A, "nevoa_abriu").is_empty());
        m.passa(); // B
        assert_eq!(contadores(&m), (1, 1), "o turno do dono não conta");
        m.tiro(A, 1);
        assert_eq!(contadores(&m), (0, 0));
        assert_eq!(m.de_tipo(A, "nevoa_abriu").len(), 1);
        assert_eq!(resultados_a(&m), vec!["nevoa", "nevoa"]);
    }

    fn resultados_a(m: &Mesa) -> Vec<String> {
        let meus = m.de_tipo(A, "tiro").into_iter().filter(|t| t["quem"] == "voce" && t["casa"] != 99);
        meus.map(|t| txt(&t["resultado"])).collect()
    }

    fn txt(v: &Value) -> String {
        v.as_str().unwrap().to_owned()
    }

    #[test]
    fn turno_de_ressaca_conta_como_um() {
        let mut m = mesa(&[Carta::Ressaca]);
        m.carta(A, Jogada::simples(Carta::Ressaca));
        m.tiro(A, 0);
        assert_eq!(m.ultima(A, "vez")["rival_nevoa"], json!(2));
        m.tiro(A, 1);
        assert_eq!(contadores(&m), (1, 1));
    }

    #[test]
    fn turno_de_arpao_conta_como_um() {
        let mut m = mesa(&[Carta::Arpao]);
        m.carta(A, Jogada::em(Carta::Arpao, 0));
        assert_eq!(contadores(&m), (1, 1));
    }

    #[test]
    fn turno_perdido_por_tempo_tambem_conta() {
        let mut m = mesa(&OUTRA);
        m.p.estoura();
        m.colhe();
        m.roda();
        assert_eq!(contadores(&m), (1, 1));
    }

    #[test]
    fn abre_com_os_resultados_na_ordem_dos_tiros() {
        let mut m = mesa(&[Carta::Salva]);
        m.carta(A, Jogada::salva(vec![0, 30, 80]));
        m.passa();
        m.tiro(A, 55);
        let abriu = m.ultima(A, "nevoa_abriu");
        let esperado = json!([
            {"casa": 0, "resultado": "acerto", "navio": null, "posto": null},
            {"casa": 30, "resultado": "agua", "navio": null, "posto": null},
            {"casa": 80, "resultado": "acerto", "navio": null, "posto": null},
            {"casa": 55, "resultado": "agua", "navio": null, "posto": null},
        ]);
        assert_eq!(abriu["tiros"], esperado);
        assert_eq!(abriu["quem"], json!("rival"));
        assert_eq!(abriu["ms"], json!(900 + 500 * 4));
    }

    #[test]
    fn navio_afundado_por_varios_tiros_presos_vem_fundo_so_no_ultimo() {
        let mut m = mesa(&[Carta::Salva]);
        // Bote inteiro e uma casa do galeão no meio.
        m.carta(A, Jogada::salva(vec![81, 0, 80]));
        assert_eq!(m.no_mar_rival(A, 80).as_deref(), Some("nevoa"));
        assert_eq!(m.retrato(A)["afundados_rival"], json!([]));
        m.passa();
        m.tiro(A, 30);
        let abriu = m.ultima(A, "nevoa_abriu");
        let bote = json!({"navio": "bote", "casa": 80, "horiz": true});
        assert_eq!(abriu["tiros"][0], json!({"casa": 81, "resultado": "acerto", "navio": null, "posto": null}));
        assert_eq!(abriu["tiros"][2], json!({"casa": 80, "resultado": "fundo", "navio": "bote", "posto": bote}));
        assert_eq!(abriu["ms"], json!(900 + 500 * 4 + 1500));
        assert_eq!(m.no_mar_rival(A, 81).as_deref(), Some("fundo"));
        assert_eq!(m.retrato(A)["afundados_rival"], json!([bote]));
    }

    #[test]
    fn navio_comecado_antes_e_terminado_dentro() {
        let mut m = Mesa::nova(&OUTRA, &[Carta::Nevoa]);
        m.tiro(A, 80);
        m.carta(B, Jogada::simples(Carta::Nevoa));
        m.passa();
        m.tiro(A, 81);
        assert_eq!(m.no_mar_rival(A, 80).as_deref(), Some("acerto"));
        assert_eq!(m.no_seu_mar(B, 81).as_deref(), Some("fundo"));
        m.passa();
        m.tiro(A, 99);
        assert_eq!(m.ultima(A, "nevoa_abriu")["tiros"][0]["resultado"], json!("fundo"));
        assert_eq!(m.no_mar_rival(A, 80).as_deref(), Some("fundo"));
    }

    #[test]
    fn o_tiro_que_acaba_a_batalha_nao_se_esconde() {
        let mut m = Mesa::nova(&OUTRA, &[Carta::Nevoa]);
        let navios: Vec<u8> = frota_a().iter().flat_map(casas_de).collect();
        a_atira_em(&mut m, &navios[..15]);
        m.tiro(A, 99);
        m.carta(B, Jogada::simples(Carta::Nevoa));
        m.passa();
        m.tiro(A, navios[15]);
        assert_eq!(m.ultima(A, "tiro")["resultado"], json!("nevoa"));
        m.passa();
        m.tiro(A, navios[16]);
        assert!(m.p.acabou());
        assert_eq!(m.ultima(A, "tiro")["resultado"], json!("fundo"));
        assert_eq!(m.ultima(A, "tiro")["navio"], json!("bote"));
    }
}

mod isca {
    use super::*;

    /// A passa, B arma a isca na casa 55 e passa. Vez de A.
    fn mesa(mao_a: &[Carta], mao_b: &[Carta]) -> Mesa {
        let mut m = Mesa::nova(mao_a, mao_b);
        m.passa();
        m.carta(B, Jogada::em(Carta::Isca, 55));
        m.passa_evitando(&[55]);
        m.limpa();
        m
    }

    fn reveladas(m: &Mesa, lado: Lado) -> usize {
        m.de_tipo(lado, "isca_revelada").len()
    }

    #[test]
    fn so_em_agua_nao_atirada_do_proprio_mar() {
        let mut m = Mesa::nova(&OUTRA, &[Carta::Isca]);
        m.tiro(A, 99);
        for casa in [0, 81, 99, 100, 255] {
            assert_eq!(m.joga(B, &Jogada::em(Carta::Isca, casa)), Err(Codigo::CasaInvalida), "{casa}");
        }
        // Encostada em navio pode: só não pode ter navio.
        m.carta(B, Jogada::em(Carta::Isca, 10));
        assert_eq!(m.retrato(B)["isca"], json!({"casa": 10, "mordida": false}));
    }

    #[test]
    fn mordida_parece_acerto_e_o_dono_ve_isca() {
        let mut m = mesa(&OUTRA, &[Carta::Isca]);
        m.tiro(A, 55);
        assert_eq!(m.ultima(A, "tiro")["resultado"], json!("acerto"));
        assert_eq!(m.ultima(B, "tiro")["resultado"], json!("isca"));
        assert_eq!(m.no_mar_rival(A, 55).as_deref(), Some("acerto"));
        assert_eq!(m.no_seu_mar(B, 55).as_deref(), Some("isca"));
        assert_eq!(m.retrato(B)["isca"], json!({"casa": 55, "mordida": true}));
        assert_eq!(m.joga(B, &Jogada::em(Carta::Sonar, 55)), Err(Codigo::CartaIndisponivel));
    }

    #[test]
    fn revela_depois_de_mais_dois_tiros() {
        let mut m = mesa(&OUTRA, &[Carta::Isca]);
        m.tiro(A, 55);
        m.passa();
        m.tiro(A, 30);
        assert_eq!(reveladas(&m, A), 0);
        m.passa();
        m.tiro(A, 31);
        for (lado, quem) in [(A, "rival"), (B, "voce")] {
            let msg = json!({"t": "isca_revelada", "quem": quem, "casa": 55, "ms": 900});
            assert_eq!(m.de_tipo(lado, "isca_revelada"), vec![msg]);
        }
        assert_eq!(m.no_mar_rival(A, 55).as_deref(), Some("agua"));
        assert_eq!(m.joga(B, &Jogada::em(Carta::Sonar, 55)), Err(Codigo::CartaIndisponivel));
        m.passa();
        assert_eq!(m.atira(A, 55), Err(Codigo::CasaInvalida), "virou água atirada");
        m.passa();
        m.passa();
        assert_eq!(reveladas(&m, A), 1, "só uma vez");
    }

    #[test]
    fn tiros_antes_da_mordida_nao_contam() {
        let mut m = mesa(&OUTRA, &[Carta::Isca]);
        m.tiro(A, 97);
        m.passa();
        m.tiro(A, 96);
        m.passa();
        m.tiro(A, 55);
        m.passa();
        m.tiro(A, 95);
        assert_eq!(reveladas(&m, A), 0);
    }

    #[test]
    fn revela_no_meio_de_uma_salva() {
        let mut m = mesa(&[Carta::Salva], &[Carta::Isca]);
        m.carta(A, Jogada::salva(vec![55, 30, 31]));
        let tipos: Vec<Value> = m.novas(A).iter().map(|x| x["t"].clone()).collect();
        let esperado = ["carta", "voo", "tiro", "voo", "tiro", "voo", "tiro", "isca_revelada", "vez"];
        assert_eq!(tipos, esperado.map(Value::from));
    }

    #[test]
    fn revela_logo_depois_do_segundo_tiro_dentro_da_salva() {
        let mut m = mesa(&[Carta::Salva], &[Carta::Isca]);
        m.tiro(A, 55);
        m.passa();
        m.limpa();
        m.carta(A, Jogada::salva(vec![30, 31, 32]));
        let tipos: Vec<Value> = m.novas(A).iter().map(|x| x["t"].clone()).collect();
        let esperado = ["carta", "voo", "tiro", "voo", "tiro", "isca_revelada", "voo", "tiro", "vez"];
        assert_eq!(tipos, esperado.map(Value::from));
    }

    #[test]
    fn mordida_na_nevoa_e_revelada_depois_que_ela_abre() {
        let mut m = Mesa::nova(&OUTRA, &[Carta::Isca, Carta::Nevoa]);
        m.passa();
        m.carta(B, Jogada::em(Carta::Isca, 55));
        m.passa_evitando(&[55]);
        m.passa_evitando(&[55]);
        m.carta(B, Jogada::simples(Carta::Nevoa));
        m.passa_evitando(&[55]);
        m.tiro(A, 55);
        assert_eq!(m.ultima(A, "tiro")["resultado"], json!("nevoa"));
        m.passa();
        m.tiro(A, 30);
        assert_eq!(m.ultima(A, "nevoa_abriu")["tiros"][0]["resultado"], json!("acerto"));
        assert_eq!(m.no_mar_rival(A, 55).as_deref(), Some("acerto"));
        m.passa();
        m.tiro(A, 31);
        assert_eq!(reveladas(&m, A), 1);
        assert_eq!(m.no_mar_rival(A, 55).as_deref(), Some("agua"));
    }

    /// Documento, `isca_revelada`: "A casa vira água para o atirador". Abrir a névoa depois
    /// não pode transformá-la de volta em acerto.
    #[test]
    fn revelada_dentro_da_nevoa_continua_agua_quando_ela_abre() {
        let mut m = Mesa::nova(&[Carta::Salva], &[Carta::Isca, Carta::Nevoa]);
        m.passa();
        m.carta(B, Jogada::em(Carta::Isca, 55));
        m.passa_evitando(&[55]);
        m.passa_evitando(&[55]);
        m.carta(B, Jogada::simples(Carta::Nevoa));
        m.passa_evitando(&[55]);
        m.carta(A, Jogada::salva(vec![55, 30, 31]));
        assert_eq!(reveladas(&m, A), 1);
        assert_eq!(m.no_mar_rival(A, 55).as_deref(), Some("agua"));
        m.passa();
        m.passa();
        let abriu = m.ultima(A, "nevoa_abriu");
        assert_ne!(abriu["tiros"][0]["resultado"], json!("acerto"), "nevoa_abriu diz acerto na isca já revelada");
        assert_eq!(m.no_mar_rival(A, 55).as_deref(), Some("agua"));
    }

    #[test]
    fn o_casco_no_tiro_da_isca_nao_a_morde() {
        let mut m = mesa(&OUTRA, &[Carta::Isca, Carta::Casco]);
        m.atira(A, 55).unwrap();
        m.defende(B, m.voo()).unwrap();
        m.roda();
        assert_eq!(m.retrato(B)["isca"], json!({"casa": 55, "mordida": false}));
    }
}

mod sonar {
    use super::*;

    fn sonda(m: &mut Mesa, casa: u8) -> (Vec<u8>, Value) {
        m.carta(A, Jogada::em(Carta::Sonar, casa));
        let s = m.ultima(A, "sonar");
        (casas(&s["casas"]), s["achou"].clone())
    }

    fn mesa() -> Mesa {
        Mesa::nova(&[Carta::Sonar], &[Carta::Isca])
    }

    #[test]
    fn o_centro_fica_nas_linhas_e_colunas_de_1_a_8() {
        for casa in 0..=255u8 {
            let vale = casa < 100 && (1..=8).contains(&(casa / 10)) && (1..=8).contains(&(casa % 10));
            let r = mesa().joga(A, &Jogada::em(Carta::Sonar, casa));
            assert_eq!(r.is_ok(), vale, "{casa}");
        }
    }

    #[test]
    fn acha_navio_na_area() {
        assert_eq!(sonda(&mut mesa(), 11), (vizinhas(11), json!(true)));
        assert_eq!(sonda(&mut mesa(), 55), (vizinhas(55), json!(false)));
    }

    #[test]
    fn casas_atiradas_ficam_fora_da_area_e_da_resposta() {
        let mut m = mesa();
        a_atira_em(&mut m, &[80, 81]);
        let (area, achou) = sonda(&mut m, 81);
        assert_eq!(area, vec![70, 71, 72, 82, 90, 91, 92]);
        assert_eq!(achou, json!(false), "os cascos da área já foram atirados");
    }

    #[test]
    fn a_isca_nao_conta() {
        let mut m = mesa();
        m.passa();
        m.carta(B, Jogada::em(Carta::Isca, 55));
        m.passa_evitando(&[55]);
        assert_eq!(sonda(&mut m, 55), (vizinhas(55), json!(false)));
    }

    #[test]
    fn nao_gasta_o_turno() {
        let mut m = mesa();
        sonda(&mut m, 55);
        assert_eq!(m.p.vez(), Some(A));
        assert_eq!(m.ultima(A, "vez"), com(vez("voce", 1), &[("carta_jogada", json!(true))]));
    }
}

mod farol {
    use super::*;

    fn revela(m: &mut Mesa) -> u8 {
        m.carta(A, Jogada::simples(Carta::Farol));
        m.ultima(A, "farol")["casa"].as_u64().unwrap() as u8
    }

    #[test]
    fn mostra_aos_dois_uma_casa_de_navio_e_gasta_o_turno() {
        let mut vistas = std::collections::HashSet::new();
        for semente in 0..300 {
            let mut m = Mesa::com([frota_a(), frota_a()], [&[Carta::Farol], &OUTRA], semente, None);
            let casa = revela(&mut m);
            assert!(navio_em(&frota_a(), casa).is_some(), "semente {semente}: {casa}");
            assert_eq!(m.ultima(B, "farol")["casa"], json!(casa));
            assert_eq!(m.no_mar_rival(A, casa).as_deref(), Some("revelado"));
            assert_eq!(m.p.vez(), Some(B));
            vistas.insert(casa);
        }
        assert_eq!(vistas.len(), 17, "o farol alcança todo casco");
    }

    #[test]
    fn nunca_mostra_casa_ja_atirada() {
        let navios: Vec<u8> = frota_a().iter().flat_map(casas_de).collect();
        for sobra in [0, 7, 16] {
            let mut m = Mesa::com([frota_a(), frota_a()], [&[Carta::Farol], &OUTRA], 3, None);
            for (k, &casa) in navios.iter().enumerate() {
                if k != sobra {
                    m.tiro(A, casa);
                    m.passa();
                }
            }
            assert_eq!(revela(&mut m), navios[sobra]);
        }
    }

    #[test]
    fn a_casa_revelada_pode_ser_atirada_e_vira_acerto() {
        let mut m = Mesa::nova(&[Carta::Farol], &[Carta::Casco]);
        let casa = revela(&mut m);
        m.passa();
        m.atira(A, casa).unwrap();
        m.defende(B, m.voo()).unwrap();
        m.roda();
        assert_eq!(m.no_mar_rival(A, casa).as_deref(), Some("revelado"), "defendido não apaga");
        m.passa();
        m.tiro(A, casa);
        assert_eq!(m.no_mar_rival(A, casa).as_deref(), Some("acerto"));
    }
}

mod gaivota {
    use super::*;

    fn faixa(frota: Vec<mare_cega::regras::Posto>, semente: u64) -> (Vec<u8>, Value) {
        let mut m = Mesa::com([frota_a(), frota], [&[Carta::Gaivota], &OUTRA], semente, None);
        m.carta(A, Jogada::simples(Carta::Gaivota));
        assert_eq!(m.p.vez(), Some(A), "não gasta o turno");
        let g = m.ultima(A, "gaivota");
        assert_eq!(m.ultima(B, "gaivota")["casas"], g["casas"]);
        (casas(&g["casas"]), g["navio"].clone())
    }

    fn linhas(ls: [u8; 2]) -> Vec<u8> {
        ls.iter().flat_map(|l| (0..10).map(move |c| l * 10 + c)).collect()
    }

    fn colunas(cs: [u8; 2]) -> Vec<u8> {
        let mut todas: Vec<u8> = cs.iter().flat_map(|c| (0..10).map(move |l| l * 10 + c)).collect();
        todas.sort_unstable();
        todas
    }

    /// Frota com o galeão no lugar pedido e os outros longe.
    fn com_galeao(casa: u8, horiz: bool, resto: [(Navio, u8, bool); 4]) -> Vec<mare_cega::regras::Posto> {
        let mut frota = vec![posto(Navio::Galeao, casa, horiz)];
        frota.extend(resto.map(|(n, c, h)| posto(n, c, h)));
        assert!(mare_cega::regras::frota_valida(&frota));
        frota
    }

    const EM_PE: [(Navio, u8, bool); 4] =
        [(Navio::Fragata, 2, false), (Navio::Corveta, 4, false), (Navio::Escuna, 6, false), (Navio::Bote, 72, true)];
    const DEITADOS: [(Navio, u8, bool); 4] =
        [(Navio::Fragata, 20, true), (Navio::Corveta, 40, true), (Navio::Escuna, 60, true), (Navio::Bote, 27, true)];

    #[test]
    fn na_borda_a_faixa_e_para_dentro() {
        for semente in 0..20 {
            assert_eq!(faixa(frota_a(), semente), (linhas([0, 1]), json!("galeao")));
            assert_eq!(faixa(com_galeao(90, true, DEITADOS), semente).0, linhas([8, 9]));
            assert_eq!(faixa(com_galeao(0, false, EM_PE), semente).0, colunas([0, 1]));
            assert_eq!(faixa(com_galeao(9, false, EM_PE), semente).0, colunas([8, 9]));
        }
    }

    #[test]
    fn no_meio_a_outra_linha_pode_ser_qualquer_vizinha() {
        let frota = com_galeao(83, true, DEITADOS);
        let vistas: std::collections::HashSet<Vec<u8>> = (0..40).map(|s| faixa(frota.clone(), s).0).collect();
        assert_eq!(vistas, [linhas([7, 8]), linhas([8, 9])].into());
    }

    #[test]
    fn aponta_o_maior_que_ainda_nao_foi_anunciado() {
        let mut m = Mesa::nova(&[Carta::Gaivota], &OUTRA);
        a_atira_em(&mut m, &[0, 1, 2, 3, 4]);
        m.carta(A, Jogada::simples(Carta::Gaivota));
        let g = m.ultima(A, "gaivota");
        assert_eq!(g["navio"], json!("fragata"));
        assert!((20..24).all(|c| casas(&g["casas"]).contains(&c)));
    }

    #[test]
    fn navio_afundado_dentro_da_nevoa_ainda_conta_como_vivo() {
        let mut m = Mesa::nova(&[Carta::Gaivota], &[Carta::Nevoa]);
        a_atira_em(&mut m, &[0, 1, 2, 3]);
        m.tiro(A, 99);
        m.carta(B, Jogada::simples(Carta::Nevoa));
        m.passa();
        m.tiro(A, 4);
        assert_eq!(m.no_seu_mar(B, 4).as_deref(), Some("fundo"));
        m.passa();
        m.carta(A, Jogada::simples(Carta::Gaivota));
        assert_eq!(m.ultima(A, "gaivota")["navio"], json!("galeao"));
    }
}

mod tentaculo {
    use super::*;

    const MAO_B: [Carta; 3] = [Carta::Sonar, Carta::Casco, Carta::Salva];

    #[test]
    fn trava_as_cartas_por_tres_turnos_do_rival() {
        let mut m = Mesa::nova(&[Carta::Tentaculo], &MAO_B);
        m.carta(A, Jogada::simples(Carta::Tentaculo));
        assert_eq!(m.ultima(A, "vez")["rival_travadas"], json!(3));
        assert_eq!(m.ultima(B, "vez")["suas_travadas"], json!(3));
        m.passa(); // A
        for faltam in [3, 2, 1] {
            assert_eq!(m.ultima(B, "vez")["suas_travadas"], json!(faltam));
            assert_eq!(m.joga(B, &Jogada::em(Carta::Sonar, 55)), Err(Codigo::CartaIndisponivel));
            assert_eq!(m.joga(B, &Jogada::salva(vec![1, 2, 3])), Err(Codigo::CartaIndisponivel));
            m.passa(); // B
            m.passa(); // A
        }
        assert_eq!(m.ultima(B, "vez")["suas_travadas"], json!(0));
        m.carta(B, Jogada::em(Carta::Sonar, 55));
    }

    #[test]
    fn turno_de_ressaca_do_travado_conta_como_um() {
        let mut m = Mesa::nova(&[Carta::Tentaculo], &[Carta::Ressaca]);
        m.passa();
        m.passa();
        m.carta(A, Jogada::simples(Carta::Tentaculo));
        m.passa();
        m.passa();
        assert_eq!(m.ultima(B, "vez")["suas_travadas"], json!(2));
    }

    #[test]
    fn nao_gasta_o_turno_e_nao_diz_o_que_travou() {
        let mut m = Mesa::nova(&[Carta::Tentaculo], &MAO_B);
        m.carta(A, Jogada::simples(Carta::Tentaculo));
        assert_eq!(m.p.vez(), Some(A));
        assert_eq!(m.retrato(A)["cartas_rival"], json!(3));
    }
}

mod ressaca {
    use super::*;

    #[test]
    fn dois_tiros_e_uma_carta_so() {
        let mut m = Mesa::nova(&[Carta::Ressaca, Carta::Sonar, Carta::Salva], &OUTRA);
        m.carta(A, Jogada::simples(Carta::Ressaca));
        for lado in [A, B] {
            assert_eq!(m.ultima(lado, "vez")["tiros"], json!(2));
        }
        assert_eq!(m.joga(A, &Jogada::em(Carta::Sonar, 55)), Err(Codigo::CartaIndisponivel));
        m.tiro(A, 0);
        assert_eq!(m.p.vez(), Some(A));
        assert_eq!(m.ultima(A, "vez")["tiros"], json!(1));
        assert_eq!(m.joga(A, &Jogada::salva(vec![1, 2, 3])), Err(Codigo::CartaIndisponivel));
        m.tiro(A, 1);
        assert_eq!(m.p.vez(), Some(B));
        assert_eq!(m.ultima(B, "vez")["tiros"], json!(1), "o rival não herda");
    }
}
