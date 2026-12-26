//! O que cada lado recebe e o que não recebe.
//!
//! Três provas: o JSON inteiro de cada carta, para os dois lados; a não-interferência entre
//! partidas que só diferem em segredos do rival; e partidas aleatórias conferidas passo a passo
//! por um juiz que não usa o código das regras.

mod comum;

use comum::*;
use mare_cega::partida::Lado;
use mare_cega::protocolo::{Jogada, MotivoFim};
use mare_cega::regras::{CARTAS, Carta, FROTA, Navio, Posto, sorteia_cartas, sorteia_frota};
use mare_cega::sorte::Sorte;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet, HashMap};

// ═══ JSON inteiro, carta por carta ══════════════════════════════════

const NADA: [Carta; 1] = [Carta::Ressaca];

#[track_caller]
fn receberam(mesa: &mut Mesa, a: &[Value], b: &[Value]) {
    assert_eq!(mesa.novas(A), a, "lado A");
    assert_eq!(mesa.novas(B), b, "lado B");
}

fn com_navio(mut v: Value, navio: &str) -> Value {
    v["navio"] = json!(navio);
    v
}

fn bote() -> Value {
    json!({"navio": "bote", "casa": 80, "horiz": true})
}

/// Um tiro inteiro: voo e queda iguais para os dois, mudando só `quem`.
fn bala(n: u32, casa: u8, resultado: &str, ms_voo: u32, ms: u32) -> [Vec<Value>; 2] {
    ["voce", "rival"].map(|quem| vec![voo(n, quem, casa, ms_voo), caiu(n, quem, casa, resultado, ms)])
}

/// Junta pedaços comuns aos dois lados.
fn junta(partes: Vec<[Vec<Value>; 2]>) -> [Vec<Value>; 2] {
    let mut todos = [Vec::new(), Vec::new()];
    for [a, b] in partes {
        todos[A].extend(a);
        todos[B].extend(b);
    }
    todos
}

/// `vez` para os dois: `de` é quem tem a vez; os campos valem para quem vê em primeira pessoa.
fn vezes(de: Lado, rodada: u32, campos: &[(&str, Value)]) -> [Vec<Value>; 2] {
    let de_quem = |lado: Lado| if lado == de { "voce" } else { "rival" };
    [A, B].map(|l| vec![com(vez(de_quem(l), rodada), campos)])
}

fn carta_de_a(carta: &str) -> [Vec<Value>; 2] {
    [vec![jogou("voce", carta)], vec![jogou("rival", carta)]]
}

#[test]
fn tiro_na_agua() {
    let mut m = Mesa::nova(&NADA, &NADA);
    m.tiro(A, 99);
    let [a, b] = junta(vec![bala(1, 99, "agua", 1700, 1000), vezes(B, 1, &[])]);
    receberam(&mut m, &a, &b);
}

#[test]
fn tiro_no_casco_so_o_dono_sabe_o_navio() {
    let mut m = Mesa::nova(&NADA, &NADA);
    m.tiro(A, 0);
    let [a, mut b] = junta(vec![bala(1, 0, "acerto", 1700, 1200), vezes(B, 1, &[])]);
    b[1] = com_navio(b[1].clone(), "galeao");
    receberam(&mut m, &a, &b);
}

#[test]
fn tiro_que_afunda_mostra_o_navio_aos_dois() {
    let mut m = Mesa::nova(&NADA, &NADA);
    m.tiro(A, 80);
    m.tiro(B, 99);
    m.limpa();
    m.tiro(A, 81);
    let [mut a, mut b] = junta(vec![bala(3, 81, "fundo", 1700, 3000), vezes(B, 2, &[])]);
    for lista in [&mut a, &mut b] {
        lista[1]["navio"] = json!("bote");
        lista[1]["posto"] = bote();
    }
    receberam(&mut m, &a, &b);
}

#[test]
fn salva() {
    let mut m = Mesa::nova(&[Carta::Salva], &NADA);
    m.carta(A, Jogada::salva(vec![99, 0, 98]));
    let [a, mut b] = junta(vec![
        carta_de_a("salva"),
        bala(1, 99, "agua", 1200, 1000),
        bala(2, 0, "acerto", 1200, 1200),
        bala(3, 98, "agua", 1200, 1000),
        vezes(B, 1, &[]),
    ]);
    b[4] = com_navio(b[4].clone(), "galeao");
    receberam(&mut m, &a, &b);
}

#[test]
fn linha() {
    let mut m = Mesa::nova(&[Carta::Linha], &NADA);
    m.carta(A, Jogada::linha(3, true));
    let [a, mut b] = junta(vec![
        carta_de_a("linha"),
        bala(1, 3, "acerto", 1200, 1200),
        bala(2, 4, "acerto", 1200, 1200),
        bala(3, 5, "agua", 1200, 1000),
        bala(4, 6, "agua", 1200, 1000),
        vezes(B, 1, &[]),
    ]);
    b[2] = com_navio(b[2].clone(), "galeao");
    b[4] = com_navio(b[4].clone(), "galeao");
    receberam(&mut m, &a, &b);
}

#[test]
fn arpao() {
    let mut m = Mesa::nova(&[Carta::Arpao], &NADA);
    m.carta(A, Jogada::em(Carta::Arpao, 0));
    let extra = [("carta_jogada", json!(true)), ("tiros", json!(0)), ("arpao", json!(2))];
    let [a, mut b] = junta(vec![carta_de_a("arpao"), bala(1, 0, "acerto", 1700, 1200), vezes(A, 1, &extra)]);
    b[2] = com_navio(b[2].clone(), "galeao");
    receberam(&mut m, &a, &b);
}

fn carga(quem: &str, cascos: Value) -> Value {
    json!({"t": "carga", "quem": quem, "casa": 11, "casas": [1, 10, 12, 21], "cascos": cascos, "ms": 1300})
}

#[test]
fn carga_so_quem_jogou_le() {
    let mut m = Mesa::nova(&[Carta::Carga], &NADA);
    m.carta(A, Jogada::em(Carta::Carga, 11));
    let [mut a, mut b] = junta(vec![carta_de_a("carga"), bala(1, 11, "agua", 1700, 1000)]);
    a.extend([carga("voce", json!(2)), vez("rival", 1)]);
    b.extend([carga("rival", json!(null)), vez("voce", 1)]);
    receberam(&mut m, &a, &b);
    assert_eq!(m.retrato(B)["pistas"], json!([]));
}

#[test]
fn casco() {
    let mut m = Mesa::nova(&NADA, &[Carta::Casco]);
    m.atira(A, 0).unwrap();
    // Nada muda para o atirador quando o dono do mar defende.
    receberam(&mut m, &[voo(1, "voce", 0, 1700)], &[voo(1, "rival", 0, 1700)]);
    let antes = m.retrato(A);
    m.defende(B, 1).unwrap();
    receberam(&mut m, &[], &[]);
    assert_eq!(m.retrato(A), antes);
    assert_eq!(m.p.espera(), Some(1850));
    m.roda();
    let a = [caiu(1, "voce", 0, "defendido", 1000), vez("rival", 1)];
    let b = [caiu(1, "rival", 0, "defendido", 1000), vez("voce", 1)];
    receberam(&mut m, &a, &b);
    assert_eq!(m.retrato(A)["cartas_rival"], json!(0));
    assert_eq!(m.retrato(A)["mar_rival"], json!([]));
    assert_eq!(m.retrato(B)["seu_mar"], json!([]));
}

fn nevoa_abriu(quem: &str, tiros: Value, cargas: Value, ms: u32) -> Value {
    json!({"t": "nevoa_abriu", "quem": quem, "tiros": tiros, "cargas": cargas, "ms": ms})
}

#[test]
fn nevoa() {
    let mut m = Mesa::nova(&NADA, &[Carta::Nevoa]);
    m.tiro(A, 99);
    m.limpa();
    m.carta(B, Jogada::simples(Carta::Nevoa));
    let jogada = ("carta_jogada", json!(true));
    let a = [jogou("rival", "nevoa"), com(vez("rival", 1), &[jogada.clone(), ("rival_nevoa", json!(2))])];
    let b = [jogou("voce", "nevoa"), com(vez("voce", 1), &[jogada, ("sua_nevoa", json!(2))])];
    receberam(&mut m, &a, &b);
    m.tiro(B, 99);
    m.limpa();

    // Acerto escondido: o atirador só vê névoa, no mesmo tempo da água.
    m.tiro(A, 80);
    let mut b_ve = caiu(3, "rival", 80, "acerto", 1000);
    b_ve["navio"] = json!("bote");
    let a = [
        voo(3, "voce", 80, 1700),
        caiu(3, "voce", 80, "nevoa", 1000),
        com(vez("rival", 2), &[("rival_nevoa", json!(1))]),
    ];
    let b = [voo(3, "rival", 80, 1700), b_ve, com(vez("voce", 2), &[("sua_nevoa", json!(1))])];
    receberam(&mut m, &a, &b);
    assert_eq!(m.retrato(A)["mar_rival"][0], json!({"casa": 80, "marca": "nevoa"}));
    m.tiro(B, 98);
    m.limpa();

    // Afundamento escondido até a névoa abrir.
    m.tiro(A, 81);
    let mut b_ve = caiu(5, "rival", 81, "fundo", 1000);
    b_ve["navio"] = json!("bote");
    b_ve["posto"] = bote();
    let tiros = json!([
        {"casa": 80, "resultado": "acerto", "navio": null, "posto": null},
        {"casa": 81, "resultado": "fundo", "navio": "bote", "posto": bote()},
    ]);
    let ms = 900 + 2 * 500 + 1500;
    let a = [
        voo(5, "voce", 81, 1700),
        caiu(5, "voce", 81, "nevoa", 1000),
        nevoa_abriu("rival", tiros, json!([]), ms),
        vez("rival", 3),
    ];
    let b = [voo(5, "rival", 81, 1700), b_ve, nevoa_abriu("voce", json!([]), json!([]), ms), vez("voce", 3)];
    receberam(&mut m, &a, &b);
}

#[test]
fn isca() {
    let mut m = Mesa::nova(&NADA, &[Carta::Isca]);
    m.tiro(A, 99);
    m.limpa();
    m.carta(B, Jogada::em(Carta::Isca, 55));
    let jogada = [("carta_jogada", json!(true))];
    let a = [jogou("rival", "virada"), com(vez("rival", 1), &jogada)];
    let b = [jogou("voce", "isca"), json!({"t": "isca", "casa": 55}), com(vez("voce", 1), &jogada)];
    receberam(&mut m, &a, &b);
    assert_eq!(m.retrato(A)["isca"], json!(null));
    m.tiro(B, 99);
    m.limpa();

    // Para o atirador, idêntico a um acerto.
    m.tiro(A, 55);
    let [a, mut b] = junta(vec![bala(3, 55, "acerto", 1700, 1200), vezes(B, 2, &[])]);
    b[1]["resultado"] = json!("isca");
    receberam(&mut m, &a, &b);
    m.tiro(B, 98);
    m.tiro(A, 97);
    m.tiro(B, 97);
    m.limpa();

    m.tiro(A, 96);
    let [mut a, mut b] = junta(vec![bala(7, 96, "agua", 1700, 1000)]);
    a.extend([json!({"t": "isca_revelada", "quem": "rival", "casa": 55, "ms": 900}), vez("rival", 4)]);
    b.extend([json!({"t": "isca_revelada", "quem": "voce", "casa": 55, "ms": 900}), vez("voce", 4)]);
    receberam(&mut m, &a, &b);
    assert_eq!(m.no_mar_rival(A, 55).as_deref(), Some("agua"));
}

fn sonar(quem: &str, achou: Value) -> Value {
    let casas = [0, 1, 2, 10, 11, 12, 20, 21, 22];
    json!({"t": "sonar", "quem": quem, "casa": 11, "casas": casas, "achou": achou, "ms": 1300})
}

#[test]
fn sonar_so_quem_jogou_ouve_a_resposta() {
    let mut m = Mesa::nova(&[Carta::Sonar], &NADA);
    m.carta(A, Jogada::em(Carta::Sonar, 11));
    let jogada = [("carta_jogada", json!(true))];
    let a = [jogou("voce", "sonar"), sonar("voce", json!(true)), com(vez("voce", 1), &jogada)];
    let b = [jogou("rival", "sonar"), sonar("rival", json!(null)), com(vez("rival", 1), &jogada)];
    receberam(&mut m, &a, &b);
    assert_eq!(m.retrato(A)["pistas"], json!([sonar("voce", json!(true))]));
    assert_eq!(m.retrato(B)["pistas"], json!([]));
}

#[test]
fn farol() {
    let mut m = Mesa::nova(&[Carta::Farol], &NADA);
    m.carta(A, Jogada::simples(Carta::Farol));
    let casa = m.ultima(A, "farol")["casa"].as_u64().unwrap() as u8;
    assert!(navio_em(&m.frotas[B], casa).is_some());
    let farol = |quem: &str| json!({"t": "farol", "quem": quem, "casa": casa, "ms": 1300});
    let a = [jogou("voce", "farol"), farol("voce"), vez("rival", 1)];
    let b = [jogou("rival", "farol"), farol("rival"), vez("voce", 1)];
    receberam(&mut m, &a, &b);
    assert_eq!(m.retrato(A)["mar_rival"], json!([{"casa": casa, "marca": "revelado"}]));
}

#[test]
fn gaivota() {
    let mut m = Mesa::nova(&[Carta::Gaivota], &NADA);
    m.carta(A, Jogada::simples(Carta::Gaivota));
    let casas: Vec<u8> = (0..20).collect();
    let gaivota = |quem: &str| json!({"t": "gaivota", "quem": quem, "casas": casas, "navio": "galeao", "ms": 1300});
    let jogada = [("carta_jogada", json!(true))];
    let a = [jogou("voce", "gaivota"), gaivota("voce"), com(vez("voce", 1), &jogada)];
    let b = [jogou("rival", "gaivota"), gaivota("rival"), com(vez("rival", 1), &jogada)];
    receberam(&mut m, &a, &b);
}

#[test]
fn tentaculo_nao_diz_quais_cartas() {
    let mut m = Mesa::nova(&[Carta::Tentaculo], &[Carta::Sonar, Carta::Casco]);
    m.carta(A, Jogada::simples(Carta::Tentaculo));
    let jogada = ("carta_jogada", json!(true));
    let a = [jogou("voce", "tentaculo"), com(vez("voce", 1), &[jogada.clone(), ("rival_travadas", json!(3))])];
    let b = [jogou("rival", "tentaculo"), com(vez("rival", 1), &[jogada, ("suas_travadas", json!(3))])];
    receberam(&mut m, &a, &b);
}

#[test]
fn ressaca() {
    let mut m = Mesa::nova(&[Carta::Ressaca], &NADA);
    m.carta(A, Jogada::simples(Carta::Ressaca));
    let campos = [("carta_jogada", json!(true)), ("tiros", json!(2))];
    let [a, b] = junta(vec![carta_de_a("ressaca"), vezes(A, 1, &campos)]);
    receberam(&mut m, &a, &b);
}

#[test]
fn fim_nao_mostra_a_frota_que_sobrou() {
    let mut m = Mesa::nova(&NADA, &NADA);
    m.tiro(A, 99);
    m.limpa();
    m.p.entrega(A, MotivoFim::Desistencia);
    m.colhe();
    let fim = |r: &str, tiros: u32| {
        json!({"t": "fim", "resultado": r, "motivo": "desistencia",
               "numeros": {"tiros": tiros, "acertos": 0, "rodadas": 1}})
    };
    receberam(&mut m, &[fim("derrota", 1)], &[fim("vitoria", 0)]);
}

// ═══ Não-interferência ══════════════════════════════════════════════

#[derive(Clone, Debug)]
enum P {
    Tiro(Lado, u8),
    Carta(Lado, Jogada),
    Joga(Lado, Jogada),
    Avanca,
}

fn faz(m: &mut Mesa, passo: &P) {
    match passo {
        P::Tiro(l, c) => m.tiro(*l, *c),
        P::Carta(l, j) => m.carta(*l, j.clone()),
        P::Joga(l, j) => m.joga(*l, j).expect("jogar"),
        P::Avanca => assert!(m.avanca()),
    }
}

#[derive(Clone)]
struct Mundo {
    frota_b: Vec<Posto>,
    mao_b: Vec<Carta>,
    passos: Vec<P>,
}

/// Os dois mundos, passo a passo: A tem de receber as mesmas mensagens, esperar o mesmo
/// tempo e ter o mesmo retrato. `mao_a` e a frota de A são iguais nos dois.
#[track_caller]
fn a_nao_distingue(mao_a: &[Carta], x: &Mundo, y: &Mundo) {
    let cria = |w: &Mundo| Mesa::com([frota_a(), w.frota_b.clone()], [mao_a, &w.mao_b], 11, None);
    let (mut mx, mut my) = (cria(x), cria(y));
    assert_eq!(x.passos.len(), y.passos.len());
    for (k, (px, py)) in x.passos.iter().zip(&y.passos).enumerate() {
        faz(&mut mx, px);
        faz(&mut my, py);
        assert_eq!(mx.json[A], my.json[A], "mensagens de A, passo {k}: {px:?}");
        assert_eq!(mx.esperas, my.esperas, "esperas, passo {k}: {px:?}");
        assert_eq!(mx.p.espera(), my.p.espera(), "próxima espera, passo {k}: {px:?}");
        assert_eq!(mx.retrato(A), my.retrato(A), "retrato de A, passo {k}: {px:?}");
    }
}

/// Um turno em que A usa a carta e B responde na água.
fn ida_e_volta(jogada: Jogada) -> Vec<P> {
    let mut passos = vec![P::Carta(A, jogada.clone())];
    match jogada.carta {
        Carta::Sonar | Carta::Gaivota | Carta::Tentaculo | Carta::Nevoa | Carta::Isca => passos.push(P::Tiro(A, 33)),
        Carta::Ressaca => passos.extend([P::Tiro(A, 33), P::Tiro(A, 34)]),
        _ => {}
    }
    passos.push(P::Tiro(B, 99));
    passos
}

/// Jogadas de A que não encostam nas linhas 7 e 9 do mar de B, onde está o bote.
fn todas_as_cartas_longe_do_bote() -> Vec<Jogada> {
    vec![
        Jogada::salva(vec![0, 11, 30]),
        Jogada::linha(20, true),
        Jogada::em(Carta::Arpao, 55),
        Jogada::em(Carta::Carga, 11),
        Jogada::em(Carta::Sonar, 22),
        Jogada::simples(Carta::Gaivota),
        Jogada::simples(Carta::Tentaculo),
        Jogada::simples(Carta::Ressaca),
        Jogada::simples(Carta::Nevoa),
        Jogada::em(Carta::Isca, 55),
    ]
}

#[test]
fn a_frota_do_rival_fora_dos_tiros_nao_aparece() {
    for jogada in todas_as_cartas_longe_do_bote() {
        let mao = [jogada.carta];
        let mut passos = vec![P::Tiro(A, 1), P::Tiro(B, 98)];
        passos.extend(ida_e_volta(jogada));
        passos.extend([P::Tiro(A, 56), P::Tiro(B, 97)]);
        let x = Mundo { frota_b: frota_a(), mao_b: NADA.to_vec(), passos };
        let y = Mundo { frota_b: frota_b(), ..x.clone() };
        a_nao_distingue(&mao, &x, &y);
    }
}

#[test]
fn as_cartas_escolhidas_pelo_rival_nao_aparecem() {
    let maos = [
        vec![Carta::Salva, Carta::Casco, Carta::Sonar],
        vec![Carta::Linha, Carta::Nevoa, Carta::Farol],
        vec![Carta::Carga, Carta::Isca, Carta::Tentaculo],
        vec![Carta::Arpao, Carta::Gaivota, Carta::Ressaca],
    ];
    let mut minhas = todas_as_cartas_longe_do_bote();
    minhas.push(Jogada::simples(Carta::Farol));
    for jogada in minhas {
        let mut passos = vec![P::Tiro(A, 1), P::Tiro(B, 98)];
        passos.extend(ida_e_volta(jogada.clone()));
        passos.extend([P::Tiro(A, 56), P::Tiro(B, 97)]);
        let mundo = |mao_b: &Vec<Carta>| Mundo { frota_b: frota_a(), mao_b: mao_b.clone(), passos: passos.clone() };
        for outra in &maos[1..] {
            a_nao_distingue(&[jogada.carta], &mundo(&maos[0]), &mundo(outra));
        }
    }
}

#[test]
fn o_casco_apertado_nao_aparece_ate_a_bala_cair() {
    let cria = |mao_b: &[Carta]| {
        let mut m = Mesa::nova(&NADA, mao_b);
        m.atira(A, 0).unwrap();
        m
    };
    let (mut x, y) = (cria(&[Carta::Casco]), cria(&[Carta::Nevoa]));
    x.defende(B, 1).unwrap();
    assert_eq!(x.json[A], y.json[A]);
    assert_eq!(x.p.espera(), y.p.espera());
    assert_eq!(x.retrato(A), y.retrato(A));
}

/// Num mundo a casa 88 é isca; no outro é casco, e a isca está longe.
#[test]
fn isca_e_casco_de_verdade_sao_iguais_ate_a_revelacao() {
    for resposta in [Jogada::em(Carta::Arpao, 88), Jogada::salva(vec![88, 30, 31])] {
        let passos = |casa_isca: u8| {
            let mut p = vec![P::Tiro(A, 33), P::Carta(B, Jogada::em(Carta::Isca, casa_isca)), P::Tiro(B, 99)];
            if resposta.carta == Carta::Arpao {
                p.push(P::Carta(A, resposta.clone()));
                // Um tiro depois da mordida: ainda não revela.
                p.push(P::Tiro(A, 30));
            } else {
                // Só a primeira bala da salva e a segunda, antes da revelação.
                p.push(P::Joga(A, resposta.clone()));
                p.extend(std::iter::repeat_n(P::Avanca, 5));
            }
            p
        };
        let x = Mundo { frota_b: frota_a(), mao_b: vec![Carta::Isca], passos: passos(88) };
        let y = Mundo { frota_b: frota_b(), mao_b: vec![Carta::Isca], passos: passos(77) };
        a_nao_distingue(&[resposta.carta], &x, &y);
    }
}

#[test]
fn a_casa_da_isca_nao_aparece() {
    for jogada in todas_as_cartas_longe_do_bote() {
        let mundo = |casa_isca: u8| {
            let mut passos = vec![P::Tiro(A, 1), P::Carta(B, Jogada::em(Carta::Isca, casa_isca)), P::Tiro(B, 98)];
            passos.extend(ida_e_volta(jogada.clone()));
            Mundo { frota_b: frota_a(), mao_b: vec![Carta::Isca], passos }
        };
        // 13 cai na área do sonar, 77 fica longe de tudo.
        a_nao_distingue(&[jogada.carta], &mundo(13), &mundo(77));
    }
}

/// Os mundos diferem só no bote, que A atira inteiro dentro da névoa.
#[test]
fn o_resultado_dentro_da_nevoa_nao_aparece() {
    let ataques: [(Carta, Vec<P>); 5] = [
        (Carta::Salva, vec![P::Carta(A, Jogada::salva(vec![80, 81, 30])), P::Tiro(B, 97)]),
        (Carta::Linha, vec![P::Carta(A, Jogada::linha(80, true)), P::Tiro(B, 97)]),
        (Carta::Arpao, vec![P::Carta(A, Jogada::em(Carta::Arpao, 80)), P::Tiro(B, 97), P::Tiro(A, 81), P::Tiro(B, 96)]),
        (Carta::Carga, vec![P::Carta(A, Jogada::em(Carta::Carga, 81)), P::Tiro(B, 97), P::Tiro(A, 80), P::Tiro(B, 96)]),
        (
            Carta::Ressaca,
            vec![P::Carta(A, Jogada::simples(Carta::Ressaca)), P::Tiro(A, 80), P::Tiro(A, 81), P::Tiro(B, 97)],
        ),
    ];
    for (carta, ataque) in ataques {
        let mut passos = vec![P::Tiro(A, 33), P::Carta(B, Jogada::simples(Carta::Nevoa)), P::Tiro(B, 99)];
        passos.extend(ataque);
        // A névoa abre no fim do segundo turno de A: compara até antes disso.
        while passos.iter().filter(|p| matches!(p, P::Tiro(B, _))).count() > 2 {
            passos.pop();
        }
        if matches!(carta, Carta::Arpao | Carta::Carga) {
            passos.pop(); // o segundo tiro de A abriria a névoa
        }
        let x = Mundo { frota_b: frota_a(), mao_b: vec![Carta::Nevoa], passos };
        let y = Mundo { frota_b: frota_b(), ..x.clone() };
        a_nao_distingue(&[carta], &x, &y);
    }
}

/// Informação pedida dentro da névoa não pode contar o que a névoa esconde.
#[test]
fn sonar_e_gaivota_na_nevoa_nao_contam_os_tiros_presos() {
    for jogada in [Jogada::em(Carta::Sonar, 81), Jogada::simples(Carta::Gaivota)] {
        let passos = vec![
            P::Tiro(A, 33),
            P::Carta(B, Jogada::simples(Carta::Nevoa)),
            P::Tiro(B, 99),
            P::Carta(A, Jogada::salva(vec![80, 81, 30])),
            P::Tiro(B, 98),
            P::Carta(A, jogada.clone()),
        ];
        let x = Mundo { frota_b: frota_a(), mao_b: vec![Carta::Nevoa], passos };
        let y = Mundo { frota_b: frota_b(), ..x.clone() };
        a_nao_distingue(&[Carta::Salva, jogada.carta], &x, &y);
    }
}

/// Três navios já anunciados; a escuna afunda, ou não, dentro da névoa. A Gaivota tem de
/// apontar a escuna nos dois mundos.
#[test]
fn a_gaivota_nao_conta_naufragio_escondido() {
    let mut passos = Vec::new();
    let mut deles = (0..100).rev();
    for casa in [0, 1, 2, 3, 4, 20, 21, 22, 23, 40, 41, 42] {
        passos.push(P::Tiro(A, casa));
        passos.push(P::Tiro(B, deles.next().unwrap()));
    }
    passos.extend([P::Tiro(A, 33), P::Carta(B, Jogada::simples(Carta::Nevoa)), P::Tiro(B, deles.next().unwrap())]);
    passos.extend([P::Carta(A, Jogada::salva(vec![60, 61, 62])), P::Tiro(B, deles.next().unwrap())]);
    passos.push(P::Carta(A, Jogada::simples(Carta::Gaivota)));
    let mut mudada = frota_a();
    mudada[3].casa = 62;
    let x = Mundo { frota_b: frota_a(), mao_b: vec![Carta::Nevoa], passos };
    let y = Mundo { frota_b: mudada, ..x.clone() };
    a_nao_distingue(&[Carta::Salva, Carta::Gaivota], &x, &y);
}

// ═══ Partidas aleatórias ════════════════════════════════════════════

/// A mensagem menos o envelope, para comparar com o retrato.
fn sem_t(v: &Value) -> Value {
    let mut v = v.clone();
    v.as_object_mut().unwrap().remove("t");
    v
}

fn num(v: &Value) -> u8 {
    v.as_u64().expect("número") as u8
}

fn txt(v: &Value) -> &str {
    v.as_str().expect("texto")
}

fn lista(v: &Value) -> &[Value] {
    v.as_array().expect("lista")
}

fn posto_de(v: &Value) -> Posto {
    serde_json::from_value(v.clone()).expect("posto")
}

fn nome(n: Navio) -> Value {
    serde_json::to_value(n).unwrap()
}

/// O cliente de um lado, montado só com as mensagens que ele recebeu.
#[derive(Default)]
struct Cliente {
    mar_rival: BTreeMap<u8, String>,
    seu_mar: BTreeMap<u8, String>,
    afundados: Vec<Value>,
    cartas: Vec<(Value, bool)>,
    cartas_rival: u8,
    isca: Option<(u8, bool)>,
    pistas: Vec<Value>,
    vez: Value,
}

#[derive(Default)]
struct Verdade {
    /// Casas atiradas neste mar: verdadeiro se era isca.
    atiradas: BTreeMap<u8, bool>,
    isca: Option<u8>,
    isca_mordida: bool,
    isca_revelada: bool,
    /// Névoa deste mar, e os tiros presos nela.
    nevoa: bool,
    presos: Vec<u8>,
    leituras: Vec<(u8, u8)>,
    /// Navios deste mar já anunciados ao rival.
    anunciados: Vec<Navio>,
    /// Casas deste mar que o farol mostrou.
    faroladas: BTreeSet<u8>,
}

#[derive(Default)]
struct Cobertura(HashMap<&'static str, u32>);

impl Cobertura {
    fn conta(&mut self, o_que: &'static str) {
        *self.0.entry(o_que).or_default() += 1;
    }
}

struct Juiz {
    m: Mesa,
    clientes: [Cliente; 2],
    mares: [Verdade; 2],
    lido: [usize; 2],
    atirador: Lado,
    rajada: bool,
    defendida: bool,
    /// Balas e acertos de cada atirador.
    tiros: [u32; 2],
    acertos: [u32; 2],
    semente: u64,
}

impl Juiz {
    fn nova(semente: u64, sorte: &mut Sorte) -> Self {
        let frotas = [sorteia_frota(sorte), sorteia_frota(sorte)];
        let maos = [sorteia_cartas(sorte), sorteia_cartas(sorte)];
        let prontos = [(frotas[0].clone(), maos[0].clone()), (frotas[1].clone(), maos[1].clone())];
        let comeca = sorte.ate(2);
        let p = mare_cega::partida::Partida::nova(prontos, comeca, None, Sorte::com_semente(semente ^ 0xabcd));
        let m = Mesa::abre(p, frotas);
        let clientes = [A, B].map(|l| Cliente {
            cartas: maos[l].iter().map(|c| (serde_json::to_value(c).unwrap(), false)).collect(),
            cartas_rival: 3,
            ..Default::default()
        });
        let mut juiz = Self {
            m,
            clientes,
            mares: Default::default(),
            lido: [0; 2],
            atirador: comeca,
            rajada: false,
            defendida: false,
            tiros: [0; 2],
            acertos: [0; 2],
            semente,
        };
        juiz.confere(&mut Cobertura::default());
        juiz
    }

    fn navio(&self, mar: Lado, casa: u8) -> Option<Posto> {
        navio_em(&self.m.frotas[mar], casa)
    }

    fn afundado(&self, mar: Lado, p: &Posto) -> bool {
        casas_de(p).iter().all(|c| self.mares[mar].atiradas.contains_key(c))
    }

    /// Processa as mensagens novas e confere os dois retratos.
    fn confere(&mut self, cobertura: &mut Cobertura) {
        let novas = [A, B].map(|l| self.m.json[l][self.lido[l]..].to_vec());
        self.lido = [self.m.json[0].len(), self.m.json[1].len()];
        // Primeiro a verdade, que sai das mensagens de quem a pode saber.
        for lado in [A, B] {
            for msg in &novas[lado] {
                self.verdade_de(lado, msg, cobertura);
            }
        }
        for lado in [A, B] {
            for msg in &novas[lado] {
                self.aplica(lado, msg);
                self.sem_frota_alheia(lado, msg);
            }
        }
        for lado in [A, B] {
            self.confere_retrato(lado);
        }
        // Névoa: o que abriu deixa de estar preso.
        for lado in [A, B] {
            if novas[lado].iter().any(|m| m["t"] == "nevoa_abriu" && m["quem"] == "voce") {
                self.mares[lado].presos.clear();
                self.mares[lado].leituras.clear();
            }
        }
    }

    /// Atualiza o que aconteceu de fato e confere o conteúdo de cada mensagem.
    fn verdade_de(&mut self, lado: Lado, msg: &Value, cobertura: &mut Cobertura) {
        let outro = 1 - lado;
        let s = self.semente;
        let meu = msg["quem"] == "voce";
        match txt(&msg["t"]) {
            "carta" if meu => {
                let carta: Carta = serde_json::from_value(msg["carta"].clone()).unwrap();
                cobertura.conta(match carta {
                    Carta::Salva => "salva",
                    Carta::Linha => "linha",
                    Carta::Arpao => "arpao",
                    Carta::Carga => "carga",
                    Carta::Casco => "casco jogado",
                    Carta::Nevoa => "nevoa",
                    Carta::Isca => "isca",
                    Carta::Sonar => "sonar",
                    Carta::Farol => "farol",
                    Carta::Gaivota => "gaivota",
                    Carta::Tentaculo => "tentaculo",
                    Carta::Ressaca => "ressaca",
                });
                self.rajada = matches!(carta, Carta::Salva | Carta::Linha);
                if carta == Carta::Nevoa {
                    self.mares[lado].nevoa = true;
                }
            }
            "isca" => self.mares[lado].isca = Some(num(&msg["casa"])),
            "voo" if meu => {
                self.atirador = lado;
                self.defendida = false;
                self.tiros[lado] += 1;
                assert_eq!(msg["ms"], json!(if self.rajada { 1200 } else { 1700 }), "semente {s}");
            }
            "vez" => self.rajada = false,
            // O dono do mar sabe a verdade: confere contra as frotas.
            "tiro" if !meu => {
                let casa = num(&msg["casa"]);
                if msg["resultado"] == "defendido" {
                    assert!(self.defendida, "semente {s}: defendido sem casco");
                    cobertura.conta("defendido");
                    return;
                }
                assert!(!self.defendida, "semente {s}: casco ignorado");
                assert!(!self.mares[lado].atiradas.contains_key(&casa), "semente {s}: {casa} repetida");
                let posto = self.navio(lado, casa);
                let mar = &mut self.mares[lado];
                let na_isca = posto.is_none() && mar.isca == Some(casa) && !mar.isca_mordida;
                mar.atiradas.insert(casa, na_isca);
                mar.isca_mordida |= na_isca;
                let esperado = match posto {
                    Some(p) if self.afundado(lado, &p) => ("fundo", nome(p.navio), json!(p)),
                    Some(p) => ("acerto", nome(p.navio), Value::Null),
                    None if na_isca => ("isca", Value::Null, Value::Null),
                    None => ("agua", Value::Null, Value::Null),
                };
                let veio = (txt(&msg["resultado"]), msg["navio"].clone(), msg["posto"].clone());
                assert_eq!(veio, esperado, "semente {s}: dono, casa {casa}");
                if posto.is_some() {
                    self.acertos[outro] += 1;
                }
            }
            "tiro" => {
                let casa = num(&msg["casa"]);
                let resultado = txt(&msg["resultado"]).to_owned();
                let ms = match resultado.as_str() {
                    "fundo" => 3000,
                    "acerto" => 1200,
                    _ => 1000,
                };
                assert_eq!(msg["ms"], json!(ms), "semente {s}");
                if resultado == "defendido" {
                    assert_eq!(msg["navio"], Value::Null, "semente {s}");
                    return;
                }
                let posto = self.navio(outro, casa);
                // A verdade do dono pode ainda não ter sido lida: conta a casa como atirada.
                let afundou = posto.is_some_and(|p| {
                    casas_de(&p).iter().all(|c| *c == casa || self.mares[outro].atiradas.contains_key(c))
                });
                let vencido = self.m.frotas[outro]
                    .iter()
                    .all(|p| casas_de(p).iter().all(|c| *c == casa || self.mares[outro].atiradas.contains_key(c)));
                let na_isca = posto.is_none() && self.mares[outro].isca == Some(casa);
                let esperado = if self.mares[outro].nevoa && !vencido {
                    self.mares[outro].presos.push(casa);
                    "nevoa"
                } else if afundou {
                    "fundo"
                } else if posto.is_some() || na_isca {
                    "acerto"
                } else {
                    "agua"
                };
                assert_eq!(resultado, esperado, "semente {s}: atirador, casa {casa}");
                if resultado == "fundo" {
                    cobertura.conta("fundo");
                    let p = posto.unwrap();
                    assert_eq!((&msg["navio"], &msg["posto"]), (&nome(p.navio), &json!(p)), "semente {s}");
                    self.mares[outro].anunciados.push(p.navio);
                } else {
                    assert_eq!((&msg["navio"], &msg["posto"]), (&Value::Null, &Value::Null), "semente {s}");
                }
            }
            "isca_revelada" if meu => {
                cobertura.conta("isca revelada");
                assert_eq!(Some(num(&msg["casa"])), self.mares[lado].isca, "semente {s}");
                let mar = &mut self.mares[lado];
                mar.isca_revelada = true;
            }
            "nevoa_abriu" if !meu => {
                cobertura.conta("nevoa aberta");
                self.confere_nevoa(outro, msg);
                for t in lista(&msg["tiros"]).iter().filter(|t| t["resultado"] == "fundo") {
                    let navio = posto_de(&t["posto"]).navio;
                    self.mares[outro].anunciados.push(navio);
                }
                self.mares[outro].nevoa = false;
            }
            "carga" if meu => {
                let casa = num(&msg["casa"]);
                let livres: Vec<u8> =
                    cruz(casa).into_iter().filter(|c| !self.mares[outro].atiradas.contains_key(c)).collect();
                let casas: Vec<u8> = lista(&msg["casas"]).iter().map(num).collect();
                assert_eq!(casas, livres, "semente {s}: braços de {casa}");
                let cascos = livres.iter().filter(|&&c| self.navio(outro, c).is_some()).count() as u8;
                if self.mares[outro].nevoa {
                    assert_eq!(msg["cascos"], Value::Null, "semente {s}: carga leu através da névoa");
                    self.mares[outro].leituras.push((casa, cascos));
                } else {
                    assert_eq!(msg["cascos"], json!(cascos), "semente {s}");
                }
            }
            "carga" => assert_eq!(msg["cascos"], Value::Null, "semente {s}: rival leu a carga"),
            "sonar" if meu => {
                let livres: Vec<u8> = vizinhas(num(&msg["casa"]))
                    .into_iter()
                    .filter(|c| !self.mares[outro].atiradas.contains_key(c))
                    .collect();
                let casas: Vec<u8> = lista(&msg["casas"]).iter().map(num).collect();
                assert_eq!(casas, livres, "semente {s}");
                let achou = livres.iter().any(|&c| self.navio(outro, c).is_some());
                assert_eq!(msg["achou"], json!(achou), "semente {s}");
            }
            "sonar" => assert_eq!(msg["achou"], Value::Null, "semente {s}: rival ouviu o sonar"),
            "farol" if meu => {
                let casa = num(&msg["casa"]);
                assert!(self.navio(outro, casa).is_some(), "semente {s}: farol na água");
                assert!(!self.mares[outro].atiradas.contains_key(&casa), "semente {s}: farol em casa atirada");
                assert!(self.mares[outro].faroladas.insert(casa), "semente {s}: farol repetido");
            }
            "gaivota" if meu => {
                let maior = FROTA.into_iter().find(|n| !self.mares[outro].anunciados.contains(n)).unwrap();
                assert_eq!(msg["navio"], nome(maior), "semente {s}");
                let p = *self.m.frotas[outro].iter().find(|p| p.navio == maior).unwrap();
                let casas: Vec<u8> = lista(&msg["casas"]).iter().map(num).collect();
                assert_eq!(casas.len(), 20, "semente {s}");
                assert!(casas_de(&p).iter().all(|c| casas.contains(c)), "semente {s}: faixa sem o navio");
                let faixas: BTreeSet<u8> = casas.iter().map(|c| if p.horiz { c / 10 } else { c % 10 }).collect();
                let faixas: Vec<u8> = faixas.into_iter().collect();
                assert_eq!(faixas.len(), 2, "semente {s}: faixa no sentido errado");
                assert_eq!(faixas[1] - faixas[0], 1, "semente {s}");
            }
            "fim" => {
                assert_eq!(msg["numeros"]["tiros"], json!(self.tiros[lado]), "semente {s}");
                assert_eq!(msg["numeros"]["acertos"], json!(self.acertos[lado]), "semente {s}");
            }
            _ => {}
        }
    }

    fn confere_nevoa(&self, mar: Lado, msg: &Value) {
        let s = self.semente;
        let presos = &self.mares[mar].presos;
        let tiros = lista(&msg["tiros"]);
        assert_eq!(tiros.iter().map(|t| num(&t["casa"])).collect::<Vec<_>>(), *presos, "semente {s}: ordem");
        let mut ms = 900;
        for (k, t) in tiros.iter().enumerate() {
            ms += 500;
            let casa = presos[k];
            let posto = self.navio(mar, casa);
            let ultimo = posto.is_some_and(|p| !presos[k + 1..].iter().any(|c| casas_de(&p).contains(c)));
            let esperado = match posto {
                Some(p) if ultimo && self.afundado(mar, &p) => {
                    ms += 1500;
                    assert_eq!((&t["navio"], &t["posto"]), (&nome(p.navio), &json!(p)), "semente {s}");
                    "fundo"
                }
                Some(_) => "acerto",
                None if self.mares[mar].atiradas[&casa] && !self.mares[mar].isca_revelada => "acerto",
                None => "agua",
            };
            assert_eq!(t["resultado"], json!(esperado), "semente {s}: névoa, casa {casa}");
            if t["resultado"] != "fundo" {
                assert_eq!((&t["navio"], &t["posto"]), (&Value::Null, &Value::Null), "semente {s}");
            }
        }
        assert_eq!(msg["ms"], json!(ms), "semente {s}");
        let leituras: Vec<Value> =
            self.mares[mar].leituras.iter().map(|(c, n)| json!({"casa": c, "cascos": n})).collect();
        assert_eq!(msg["cargas"], json!(leituras), "semente {s}");
    }

    /// O cliente: aplica a mensagem como o documento descreve.
    fn aplica(&mut self, lado: Lado, msg: &Value) {
        let meu = msg["quem"] == "voce";
        let c = &mut self.clientes[lado];
        let marca = |mapa: &mut BTreeMap<u8, String>, casa: u8, m: &str, posto: &Value| {
            if m == "fundo" {
                for casa in casas_de(&posto_de(posto)) {
                    mapa.insert(casa, "fundo".into());
                }
            } else {
                mapa.insert(casa, m.into());
            }
        };
        match txt(&msg["t"]) {
            "tiro" => {
                let (casa, r) = (num(&msg["casa"]), txt(&msg["resultado"]));
                if r == "defendido" {
                    if meu {
                        c.cartas_rival -= 1;
                    } else {
                        c.cartas.iter_mut().filter(|(n, _)| n == "casco").for_each(|x| x.1 = true);
                    }
                } else if meu {
                    marca(&mut c.mar_rival, casa, r, &msg["posto"]);
                    if r == "fundo" {
                        c.afundados.push(msg["posto"].clone());
                    }
                } else {
                    if r == "isca" {
                        c.isca = Some((casa, true));
                    }
                    marca(&mut c.seu_mar, casa, r, &msg["posto"]);
                }
            }
            "isca_revelada" => {
                let casa = num(&msg["casa"]);
                if meu {
                    c.isca = None;
                    c.seu_mar.insert(casa, "agua".into());
                } else {
                    c.mar_rival.insert(casa, "agua".into());
                }
            }
            "nevoa_abriu" if !meu => {
                for t in lista(&msg["tiros"]) {
                    let r = txt(&t["resultado"]);
                    marca(&mut c.mar_rival, num(&t["casa"]), r, &t["posto"]);
                    if r == "fundo" {
                        c.afundados.push(t["posto"].clone());
                    }
                }
                for l in lista(&msg["cargas"]) {
                    for p in c.pistas.iter_mut().filter(|p| p["t"] == "carga" && p["casa"] == l["casa"]) {
                        p["cascos"] = l["cascos"].clone();
                    }
                }
            }
            "carta" if meu => c.cartas.iter_mut().filter(|(n, _)| *n == msg["carta"]).for_each(|x| x.1 = true),
            "carta" => c.cartas_rival -= 1,
            "isca" => c.isca = Some((num(&msg["casa"]), false)),
            "sonar" | "gaivota" | "carga" if meu => c.pistas.push(msg.clone()),
            "farol" if meu => {
                c.mar_rival.insert(num(&msg["casa"]), "revelado".into());
            }
            "vez" => c.vez = sem_t(msg),
            _ => {}
        }
    }

    /// Nenhum posto do rival aparece em mensagem alguma sem ter afundado.
    fn sem_frota_alheia(&self, lado: Lado, v: &Value) {
        match v {
            Value::Object(o) => {
                if o.contains_key("navio") && o.contains_key("casa") && o.contains_key("horiz") {
                    let p: Posto = serde_json::from_value(json!({
                        "navio": o["navio"], "casa": o["casa"], "horiz": o["horiz"]
                    }))
                    .unwrap();
                    let meu = self.m.frotas[lado].contains(&p);
                    let afundado = self.m.frotas[1 - lado].contains(&p) && self.afundado(1 - lado, &p);
                    assert!(meu || afundado, "semente {}: lado {lado} recebeu o posto {p:?}", self.semente);
                }
                o.values().for_each(|x| self.sem_frota_alheia(lado, x));
            }
            Value::Array(l) => l.iter().for_each(|x| self.sem_frota_alheia(lado, x)),
            _ => {}
        }
    }

    fn confere_retrato(&self, lado: Lado) {
        let s = self.semente;
        let outro = 1 - lado;
        let (c, r) = (&self.clientes[lado], self.m.retrato(lado));
        self.sem_frota_alheia(lado, &r);
        let chaves: BTreeSet<&str> = r.as_object().unwrap().keys().map(String::as_str).collect();
        let documento =
            ["afundados_rival", "cartas", "cartas_rival", "frota", "isca", "mar_rival", "pistas", "seu_mar", "vez"];
        assert_eq!(chaves, documento.into(), "semente {s}");

        // Nenhuma casa de navio do rival a não ser por acerto, afundamento ou farol.
        let mar = &self.mares[outro];
        for marcada in lista(&r["mar_rival"]) {
            let (casa, marca) = (num(&marcada["casa"]), txt(&marcada["marca"]));
            let posto = self.navio(outro, casa);
            let atirada = mar.atiradas.contains_key(&casa);
            let isca = atirada && mar.atiradas[&casa];
            let vale = match marca {
                "agua" => atirada && posto.is_none(),
                "acerto" => atirada && posto.is_some() || isca && !mar.isca_revelada,
                "fundo" => posto.is_some_and(|p| mar.anunciados.contains(&p.navio) && self.afundado(outro, &p)),
                "nevoa" => atirada && mar.nevoa && mar.presos.contains(&casa),
                "revelado" => posto.is_some() && mar.faroladas.contains(&casa),
                _ => false,
            };
            assert!(vale, "semente {s}: lado {lado} vê {marca} em {casa}");
        }

        let marcas = |m: &BTreeMap<u8, String>| {
            json!(m.iter().map(|(casa, marca)| json!({"casa": casa, "marca": marca})).collect::<Vec<_>>())
        };
        assert_eq!(r["mar_rival"], marcas(&c.mar_rival), "semente {s}: mar_rival de {lado}");
        // Para o dono, o documento não diz como fica a isca já revelada: aceita as duas marcas.
        let mut seu = r["seu_mar"].clone();
        let meu = &self.mares[lado];
        if meu.isca_revelada {
            for m in seu.as_array_mut().unwrap() {
                if Some(num(&m["casa"])) == meu.isca && m["marca"] == "isca" {
                    m["marca"] = json!("agua");
                }
            }
        }
        assert_eq!(seu, marcas(&c.seu_mar), "semente {s}: seu_mar de {lado}");

        let ordena = |v: &[Value]| {
            let mut v: Vec<String> = v.iter().map(Value::to_string).collect();
            v.sort();
            v
        };
        assert_eq!(ordena(lista(&r["afundados_rival"])), ordena(&c.afundados), "semente {s}");
        let cartas: Vec<Value> = c.cartas.iter().map(|(n, u)| json!({"carta": n, "usada": u})).collect();
        assert_eq!(r["cartas"], json!(cartas), "semente {s}: cartas de {lado}");
        assert_eq!(r["cartas_rival"], json!(c.cartas_rival), "semente {s}");
        if !meu.isca_revelada {
            let isca = c.isca.map(|(casa, mordida)| json!({"casa": casa, "mordida": mordida}));
            assert_eq!(r["isca"], json!(isca), "semente {s}");
        }
        assert_eq!(r["pistas"], json!(c.pistas), "semente {s}: pistas de {lado}");

        let frota: Vec<Value> = self.m.frotas[lado]
            .iter()
            .map(|p| {
                let afundado = self.afundado(lado, p);
                json!({"navio": p.navio, "casa": p.casa, "horiz": p.horiz, "afundado": afundado})
            })
            .collect();
        assert_eq!(r["frota"], json!(frota), "semente {s}");

        if self.m.p.vez().is_some() {
            assert_eq!(r["vez"], c.vez, "semente {s}: vez de {lado}");
        } else {
            assert_eq!(r["vez"], Value::Null, "semente {s}: vez com bala no ar ou animação");
        }
    }

    // ── Jogadas sorteadas ───────────────────────────────────────────

    fn livres(&self, mar: Lado) -> Vec<u8> {
        (0..100).filter(|c| !self.mares[mar].atiradas.contains_key(c)).collect()
    }

    fn escolhe_casa(&self, mar: Lado, sorte: &mut Sorte) -> u8 {
        let livres = self.livres(mar);
        let navios: Vec<u8> = livres.iter().copied().filter(|&c| self.navio(mar, c).is_some()).collect();
        // Puxa para os navios e para a isca, para haver naufrágio e revelação.
        if let Some(isca) = self.mares[mar].isca.filter(|c| livres.contains(c))
            && sorte.chance(8)
        {
            return isca;
        }
        match sorte.escolhe(&navios) {
            Some(casa) if sorte.chance(50) => casa,
            _ => sorte.escolhe(&livres).expect("mar sem casa livre"),
        }
    }

    /// Uma jogada com mira válida para a carta, se existir.
    fn mira(&self, de: Lado, carta: Carta, sorte: &mut Sorte) -> Option<Jogada> {
        let mar = 1 - de;
        let mut livres = self.livres(mar);
        match carta {
            Carta::Salva => {
                sorte.embaralha(&mut livres);
                livres.truncate(3);
                Some(Jogada::salva(livres))
            }
            Carta::Linha => {
                let mut opcoes = Vec::new();
                for casa in 0..100u8 {
                    for horiz in [true, false] {
                        let cabe = if horiz { casa % 10 <= 6 } else { casa / 10 <= 6 };
                        let passo = if horiz { 1 } else { 10 };
                        if cabe && (0..4).any(|k| livres.contains(&(casa + k * passo))) {
                            opcoes.push((casa, horiz));
                        }
                    }
                }
                sorte.escolhe(&opcoes).map(|(c, h)| Jogada::linha(c, h))
            }
            Carta::Arpao | Carta::Carga => Some(Jogada::em(carta, self.escolhe_casa(mar, sorte))),
            Carta::Sonar => Some(Jogada::em(carta, (1 + sorte.ate(8) as u8) * 10 + 1 + sorte.ate(8) as u8)),
            Carta::Isca => {
                let vagas: Vec<u8> = self.livres(de).into_iter().filter(|&c| self.navio(de, c).is_none()).collect();
                sorte.escolhe(&vagas).map(|c| Jogada::em(carta, c))
            }
            _ => Some(Jogada::simples(carta)),
        }
    }

    fn joga_ate_o_fim(mut self, sorte: &mut Sorte, cobertura: &mut Cobertura) {
        let s = self.semente;
        let mut estouros = 0;
        let mut ultimo_voo = 0;
        for passo in 0.. {
            assert!(passo < 3000, "semente {s}: a partida não termina");
            if self.m.p.acabou() {
                break;
            }
            if let Some(ms) = self.m.p.espera() {
                let voo = self.m.json[A].iter().rev().find(|v| v["t"] == "voo").map(|v| num_grande(&v["tiro"]));
                let no_ar = voo.is_some_and(|v| v != ultimo_voo);
                if no_ar {
                    ultimo_voo = voo.unwrap();
                    let dono = 1 - self.atirador;
                    if sorte.chance(35) {
                        let antes = [self.m.json[0].len(), self.m.json[1].len()];
                        let c = &self.clientes[dono];
                        let tem = c.cartas.iter().any(|(n, usada)| n == "casco" && !usada);
                        let pode = tem && c.vez["suas_travadas"] == json!(0);
                        let r = self.m.defende(dono, ultimo_voo);
                        assert_eq!(r.is_ok(), pode, "semente {s}: casco {r:?}");
                        self.defendida = r.is_ok();
                        assert_eq!(antes, [self.m.json[0].len(), self.m.json[1].len()]);
                    }
                    assert_eq!(ms, if self.rajada { 1350 } else { 1850 }, "semente {s}");
                } else if let Some(m) = self.m.json[A].iter().rev().find(|m| m.get("ms").is_some())
                    && !["voo", "tiro", "isca_revelada"].contains(&txt(&m["t"]))
                {
                    // Fora do tiro, a pausa é o `ms` do evento anunciado.
                    assert_eq!(m["ms"], json!(ms), "semente {s}: pausa de {}", m["t"]);
                }
                let antes = self.m.json[self.atirador].len();
                self.m.avanca();
                self.confere(cobertura);
                if no_ar {
                    let novas = &self.m.json[self.atirador][antes..];
                    let espera: u64 = novas
                        .iter()
                        .filter(|m| m["t"] == "tiro" || m["t"] == "isca_revelada")
                        .map(|m| m["ms"].as_u64().unwrap())
                        .sum();
                    assert_eq!(self.m.p.espera().map(u64::from), Some(espera), "semente {s}: pausa do tiro");
                }
                continue;
            }

            let de = self.m.p.vez().expect("nem espera nem vez");
            let vez = self.clientes[de].vez.clone();
            // Pedidos recusados não dizem nada a ninguém.
            if sorte.chance(20) {
                let antes = [self.m.json[0].len(), self.m.json[1].len()];
                assert!(self.m.atira(1 - de, 0).is_err(), "semente {s}");
                let atiradas: Vec<u8> = self.mares[1 - de].atiradas.keys().copied().collect();
                if let Some(casa) = sorte.escolhe(&atiradas) {
                    assert!(self.m.atira(de, casa).is_err(), "semente {s}: casa {casa} de novo");
                }
                assert!(self.m.defende(de, ultimo_voo).is_err(), "semente {s}");
                assert_eq!(antes, [self.m.json[0].len(), self.m.json[1].len()], "semente {s}");
            }
            if estouros < 1 && sorte.chance(3) {
                estouros += 1;
                self.m.p.estoura();
                self.m.colhe();
                self.confere(cobertura);
                continue;
            }
            if sorte.chance(30) {
                let mao: Vec<Carta> =
                    self.clientes[de].cartas.iter().map(|(n, _)| serde_json::from_value(n.clone()).unwrap()).collect();
                let carta = sorte.escolhe(&CARTAS).filter(|_| sorte.chance(10)).or_else(|| sorte.escolhe(&mao));
                let carta = carta.unwrap();
                let usada = self.clientes[de].cartas.iter().any(|(n, u)| *u && *n == json!(carta));
                let pode = carta != Carta::Casco
                    && mao.contains(&carta)
                    && !usada
                    && vez["carta_jogada"] == json!(false)
                    && vez["suas_travadas"] == json!(0);
                if let Some(jogada) = self.mira(de, carta, sorte) {
                    let r = self.m.joga(de, &jogada);
                    assert_eq!(r.is_ok(), pode, "semente {s}: {jogada:?} {r:?}");
                    self.confere(cobertura);
                    if pode {
                        continue;
                    }
                }
            }
            let casa = self.escolhe_casa(1 - de, sorte);
            assert_eq!(self.m.atira(de, casa), Ok(()), "semente {s}");
            self.confere(cobertura);
        }

        cobertura.conta("fim");
        for lado in [A, B] {
            assert_eq!(self.m.de_tipo(lado, "fim").len(), 1, "semente {s}");
        }
        let resultados = [A, B].map(|l| self.m.ultima(l, "fim")["resultado"].clone());
        assert_ne!(resultados[0], resultados[1], "semente {s}");
    }
}

fn num_grande(v: &Value) -> u32 {
    v.as_u64().expect("número") as u32
}

#[test]
fn partidas_aleatorias_nunca_vazam_e_sempre_acabam() {
    let mut cobertura = Cobertura::default();
    for semente in 0..300u64 {
        let mut sorte = Sorte::com_semente(semente.wrapping_mul(0x2545_f491_4f6c_dd1d) + 1);
        Juiz::nova(semente, &mut sorte).joga_ate_o_fim(&mut sorte, &mut cobertura);
    }
    let precisa = [
        "salva",
        "linha",
        "arpao",
        "carga",
        "nevoa",
        "isca",
        "sonar",
        "farol",
        "gaivota",
        "tentaculo",
        "ressaca",
        "defendido",
        "fundo",
        "isca revelada",
        "nevoa aberta",
    ];
    for o_que in precisa {
        let vezes = cobertura.0.get(o_que).copied().unwrap_or_default();
        assert!(vezes >= 20, "pouca cobertura de {o_que}: {vezes}");
    }
    assert_eq!(cobertura.0["fim"], 300);
}
