//! A Maré contra a `Partida` de verdade: cada uma só ouve o que é do lado dela.

use std::time::{Duration, Instant};

use mare_cega::canhao::GIRO_MAX;
use mare_cega::mare::Mare;
use mare_cega::partida::{Lado, Partida};
use mare_cega::protocolo::*;
use mare_cega::regras::*;
use mare_cega::sorte::Sorte;

const NIVEIS: [Nivel; 3] = [Nivel::Calmaria, Nivel::Ressaca, Nivel::Tormenta];

/// Joga cartas e tiros quaisquer, válidos ou não.
struct Qualquer {
    sorte: Sorte,
    atiradas: [bool; CASAS],
    cartas: Vec<Carta>,
}

impl Qualquer {
    fn joga(&mut self, partida: &mut Partida, lado: Lado) {
        if self.sorte.chance(25)
            && let Some(carta) = self.sorte.escolhe(&self.cartas)
        {
            let casa = self.sorte.ate(CASAS) as u8;
            let jogada = match carta {
                Carta::Salva => Jogada::salva((0..3).map(|_| self.sorte.ate(CASAS) as u8).collect()),
                Carta::Linha => Jogada::linha(casa, self.sorte.chance(50)),
                Carta::Arpao | Carta::Carga | Carta::Sonar | Carta::Isca => Jogada::em(carta, casa),
                _ => Jogada::simples(carta),
            };
            // Recusa aqui não é problema: ele tenta qualquer coisa.
            if partida.joga(lado, &jogada).is_ok() {
                return;
            }
        }
        let livres: Vec<u8> = (0..CASAS as u8).filter(|&c| !self.atiradas[c as usize]).collect();
        partida.atira(lado, self.sorte.escolhe(&livres).unwrap()).unwrap();
    }

    fn recebe(&mut self, saida: &Saida) {
        match saida {
            &Saida::Tiro { quem: Quem::Voce, casa: Some(casa), resultado, .. } if resultado != Resultado::Defendido => {
                self.atiradas[casa as usize] = true;
            }
            Saida::NevoaAbriu { quem: Quem::Rival, tiros, .. } => {
                for t in tiros {
                    self.atiradas[t.casa as usize] = true;
                }
            }
            _ => {}
        }
    }
}

enum Jogador {
    Ia(Box<Mare>),
    Acaso(Qualquer),
}

#[derive(Default)]
struct Medida {
    jogadas: u32,
    cartas: [u32; 12],
    defesas: u32,
    total: Duration,
    pior: Duration,
}

impl Jogador {
    fn ia(nivel: Nivel, semente: u64) -> (Self, (Vec<Posto>, Vec<Carta>)) {
        let mut mare = Box::new(Mare::nova(nivel, Sorte::com_semente(semente)));
        let pronto = mare.prepara();
        assert!(frota_valida(&pronto.0) && cartas_validas(&pronto.1));
        (Jogador::Ia(mare), pronto)
    }

    fn acaso(semente: u64) -> (Self, (Vec<Posto>, Vec<Carta>)) {
        let mut sorte = Sorte::com_semente(semente);
        let (frota, cartas) = (sorteia_frota(&mut sorte), sorteia_cartas(&mut sorte));
        let j = Qualquer { sorte, atiradas: [false; CASAS], cartas: cartas.clone() };
        (Jogador::Acaso(j), (frota, cartas))
    }
}

/// Uma partida inteira. Devolve o vencedor e os tiros dele.
fn partida(
    a: (Jogador, (Vec<Posto>, Vec<Carta>)),
    b: (Jogador, (Vec<Posto>, Vec<Carta>)),
    semente: u64,
    medida: &mut Medida,
) -> (Lado, u32) {
    let mut jogadores = [a.0, b.0];
    let mut p = Partida::nova([a.1, b.1], semente as usize % 2, None, Sorte::com_semente(semente));
    p.comeca();
    let mut fim = None;
    for _ in 0..3000 {
        for (lado, saida) in std::mem::take(&mut p.saidas) {
            match &mut jogadores[lado] {
                Jogador::Ia(mare) => {
                    if let Saida::Voo { quem: Quem::Rival, tiro, casa: Some(casa), .. } = saida
                        && mare.defende(casa)
                    {
                        assert_eq!(p.defende(lado, tiro), Ok(()), "defesa recusada (semente {semente})");
                        medida.defesas += 1;
                    }
                    mare.recebe(&saida);
                }
                Jogador::Acaso(j) => j.recebe(&saida),
            }
            if let Saida::Fim { resultado: Desfecho::Vitoria, motivo, numeros } = saida {
                assert_eq!(motivo, MotivoFim::Frota);
                fim = Some((lado, numeros.tiros));
            }
        }
        if let Some(fim) = fim {
            return fim;
        }
        let Some(lado) = p.vez() else {
            p.avanca();
            continue;
        };
        match &mut jogadores[lado] {
            Jogador::Ia(mare) => {
                let antes = Instant::now();
                let jogada = mare.joga();
                let levou = antes.elapsed();
                medida.jogadas += 1;
                medida.total += levou;
                medida.pior = medida.pior.max(levou);
                let feito = match &jogada {
                    Entrada::Atirar { casa } => p.atira(lado, *casa),
                    Entrada::Carta(j) => {
                        medida.cartas[j.carta as usize] += 1;
                        p.joga(lado, j)
                    }
                    outra => panic!("jogada estranha: {outra:?}"),
                };
                assert_eq!(feito, Ok(()), "recusada: {jogada:?} (semente {semente})");
            }
            Jogador::Acaso(j) => j.joga(&mut p, lado),
        }
    }
    panic!("a partida não terminou (semente {semente})");
}

#[test]
fn mare_contra_mare_sempre_termina_sem_jogada_recusada() {
    let mut medida = Medida::default();
    for semente in 0..270u64 {
        let a = NIVEIS[semente as usize % 3];
        let b = NIVEIS[semente as usize / 3 % 3];
        partida(Jogador::ia(a, semente * 2 + 1), Jogador::ia(b, semente * 2 + 2), semente, &mut medida);
    }
    // Todas as cartas de jogar saíram, e o Casco também.
    for carta in CARTAS.into_iter().filter(|&c| c != Carta::Casco) {
        assert!(medida.cartas[carta as usize] > 0, "{carta:?} nunca foi jogada");
    }
    assert!(medida.defesas > 0);
}

#[test]
fn mare_contra_o_acaso_nos_tres_niveis() {
    let mut medida = Medida::default();
    for nivel in NIVEIS {
        let mut vitorias = 0;
        for semente in 0..100u64 {
            let ia = Jogador::ia(nivel, semente + 500);
            let acaso = Jogador::acaso(semente + 9000);
            let (vencedor, _) = partida(ia, acaso, semente, &mut medida);
            vitorias += u32::from(vencedor == 0);
        }
        println!("{nivel:?} contra o acaso: {vitorias} de 100");
        let minimo = if nivel == Nivel::Calmaria { 60 } else { 95 };
        assert!(vitorias >= minimo, "{nivel:?} venceu só {vitorias}");
    }
}

/// Tiros até afundar uma frota que não revida: o alvo só atira na água ou deixa o turno passar.
fn tiros_no_mar_parado(nivel: Nivel, semente: u64, medida: &mut Medida) -> u32 {
    let (mut ia, pronto) = Jogador::ia(nivel, semente + 1);
    let Jogador::Ia(mare) = &mut ia else { unreachable!() };
    let mut sorte = Sorte::com_semente(semente + 70_000);
    let alvo = sorteia_frota(&mut sorte);
    // Só cartas que o alvo nunca joga.
    let cartas = vec![Carta::Salva, Carta::Sonar, Carta::Ressaca];
    let navios: Vec<u8> = pronto.0.iter().flat_map(|p| p.casas().unwrap()).collect();
    let mut agua = (0..CASAS as u8).filter(|c| !navios.contains(c));
    let mut p = Partida::nova([pronto, (alvo, cartas)], 0, None, Sorte::com_semente(semente));
    p.comeca();
    let mut passou = 0;
    for _ in 0..3000 {
        for (lado, saida) in std::mem::take(&mut p.saidas) {
            if lado == 0 {
                mare.recebe(&saida);
                if let Saida::Fim { resultado, numeros, .. } = saida {
                    assert_eq!(resultado, Desfecho::Vitoria);
                    return numeros.tiros;
                }
            }
        }
        match p.vez() {
            None => p.avanca(),
            Some(0) => {
                let antes = Instant::now();
                let jogada = mare.joga();
                let levou = antes.elapsed();
                medida.jogadas += 1;
                medida.total += levou;
                medida.pior = medida.pior.max(levou);
                let feito = match &jogada {
                    Entrada::Atirar { casa } => p.atira(0, *casa),
                    Entrada::Carta(j) => p.joga(0, j),
                    outra => panic!("jogada estranha: {outra:?}"),
                };
                assert_eq!(feito, Ok(()), "recusada: {jogada:?} (semente {semente})");
            }
            // Três turnos perdidos seguidos perdem: a cada dois, um tiro na água.
            Some(_) if passou < 2 => {
                passou += 1;
                p.estoura();
            }
            Some(_) => {
                passou = 0;
                p.atira(1, agua.next().expect("acabou a água")).unwrap();
            }
        }
    }
    panic!("a partida não terminou (semente {semente})");
}

#[test]
fn quanto_mais_brava_menos_tiros() {
    const PARTIDAS: u64 = 200;
    let medias = NIVEIS.map(|nivel| {
        let mut medida = Medida::default();
        let total: u32 = (0..PARTIDAS).map(|s| tiros_no_mar_parado(nivel, s, &mut medida)).sum();
        let media = f64::from(total) / PARTIDAS as f64;
        let por_jogada = medida.total / medida.jogadas;
        println!("{nivel:?}: {media:.1} tiros; jogada média {por_jogada:?}, pior {:?}", medida.pior);
        // Só em release o relógio diz alguma coisa.
        if !cfg!(debug_assertions) {
            assert!(por_jogada < Duration::from_millis(2), "{nivel:?}: {por_jogada:?}");
        }
        media
    });
    let [calmaria, ressaca, tormenta] = medias;
    assert!(tormenta + 3.0 < ressaca && ressaca + 8.0 < calmaria, "{medias:?}");
    assert!((60.0..92.0).contains(&calmaria), "calmaria {calmaria}");
    assert!((35.0..72.0).contains(&ressaca), "ressaca {ressaca}");
    assert!((25.0..55.0).contains(&tormenta), "tormenta {tormenta}");
}

// ── Mensagens soltas ────────────────────────────────────────────────

fn vez(quem: Quem, rodada: u32, travadas: u8) -> Saida {
    Saida::Vez(Vez {
        quem,
        tiros: 1,
        arpao: 0,
        carta_jogada: false,
        suas_travadas: travadas,
        rival_travadas: 0,
        sua_nevoa: 0,
        rival_nevoa: 0,
        rodada,
        prazo_ms: None,
        motivo: None,
        vento: None,
    })
}

fn tiro(quem: Quem, casa: u8, resultado: Resultado) -> Saida {
    Saida::Tiro { tiro: 1, quem, casa: Some(casa), resultado, navio: None, posto: None, ms: 0 }
}

fn casa_atirada(mare: &mut Mare) -> u8 {
    match mare.joga() {
        Entrada::Atirar { casa } => casa,
        outra => panic!("esperava um tiro: {outra:?}"),
    }
}

#[test]
fn a_isca_revelada_e_esquecida() {
    let vizinhas = [34, 43, 45, 54];
    for nivel in NIVEIS {
        for semente in 0..60 {
            let nova = || {
                let mut m = Mare::nova(nivel, Sorte::com_semente(semente));
                m.prepara();
                m.recebe(&vez(Quem::Voce, 1, 0));
                m
            };
            let (mut enganada, mut limpa) = (nova(), nova());
            enganada.recebe(&tiro(Quem::Voce, 44, Resultado::Acerto));
            limpa.recebe(&tiro(Quem::Voce, 44, Resultado::Agua));
            if nivel != Nivel::Calmaria {
                let mut curiosa = nova();
                curiosa.recebe(&tiro(Quem::Voce, 44, Resultado::Acerto));
                assert!(vizinhas.contains(&casa_atirada(&mut curiosa)), "{nivel:?} não cercou o acerto");
            }
            enganada.recebe(&Saida::IscaRevelada { quem: Quem::Rival, casa: 44, ms: 0 });
            for _ in 0..3 {
                assert_eq!(enganada.joga(), limpa.joga(), "{nivel:?} ainda lembra da isca");
            }
        }
    }
}

#[test]
fn casco_so_com_a_carta_na_mao() {
    let (mut com, mut sem) = (0, 0);
    let mut defesas = [0; 3];
    for semente in 0..300 {
        for (n, nivel) in NIVEIS.into_iter().enumerate() {
            let mut mare = Mare::nova(nivel, Sorte::com_semente(semente));
            assert!(!mare.defende(0), "sem preparar não há carta");
            let (frota, cartas) = mare.prepara();
            let navios: Vec<u8> = frota.iter().flat_map(|p| p.casas().unwrap()).collect();
            if !cartas.contains(&Carta::Casco) {
                sem += 1;
                assert!((0..=255).all(|c| !mare.defende(c)));
                continue;
            }
            com += 1;
            // Água, casa fora do mar, carta travada: nunca.
            assert!((0..=255).filter(|c| !navios.contains(c)).all(|c| !mare.defende(c)));
            mare.recebe(&vez(Quem::Rival, 2, 3));
            assert!(navios.iter().all(|&c| !mare.defende(c)));
            mare.recebe(&vez(Quem::Rival, 3, 0));
            defesas[n] += u32::from(mare.defende(navios[0]));
            // Casa já atingida: nunca.
            mare.recebe(&tiro(Quem::Rival, navios[0], Resultado::Acerto));
            assert!(!mare.defende(navios[0]));
            // Carta gasta: nunca mais.
            mare.recebe(&tiro(Quem::Rival, navios[1], Resultado::Defendido));
            assert!(navios.iter().all(|&c| !mare.defende(c)));
        }
    }
    assert!(com > 0 && sem > 0);
    assert!(defesas.iter().all(|&d| d > 0) && defesas[0] < defesas[2], "{defesas:?}");
}

/// Mensagem sem pé nem cabeça, com casas até fora do mar.
fn qualquer_saida(s: &mut Sorte) -> Saida {
    let casa = s.ate(120) as u8;
    let casas: Vec<u8> = (0..s.ate(25)).map(|_| s.ate(120) as u8).collect();
    let quem = if s.chance(50) { Quem::Voce } else { Quem::Rival };
    let resultado = s
        .escolhe(&[
            Resultado::Agua,
            Resultado::Acerto,
            Resultado::Fundo,
            Resultado::Defendido,
            Resultado::Nevoa,
            Resultado::Isca,
            Resultado::Repetida,
            Resultado::Fora,
        ])
        .unwrap();
    let navio = s.escolhe(&FROTA).unwrap();
    let posto = s.chance(70).then(|| Posto { navio, casa, horiz: s.chance(50) });
    let talvez = s.chance(60);
    let n = s.ate(8) as u8;
    match s.ate(10) {
        0 => {
            let Saida::Vez(mut v) = vez(quem, s.ate(30) as u32, u8::from(s.chance(20))) else { unreachable!() };
            v.tiros = s.ate(3) as u8;
            v.arpao = u8::from(s.chance(10));
            v.carta_jogada = s.chance(20);
            // Às vezes a sala é de canhão, com vento de qualquer tamanho.
            v.vento = s.chance(40).then(|| Vento { x: s.sino() as f32 * 9.0, z: s.sino() as f32 * 9.0 });
            Saida::Vez(v)
        }
        1 => Saida::Tiro { tiro: 1, quem, casa: Some(casa), resultado, navio: Some(navio), posto, ms: 0 },
        2 => Saida::IscaRevelada { quem, casa, ms: 0 },
        3 => {
            let tiros = casas.iter().map(|&casa| TiroNaNevoa { casa, resultado, navio: None, posto }).collect();
            Saida::NevoaAbriu { quem, tiros, cargas: vec![Leitura { casa, cascos: n }], ms: 0 }
        }
        4 => Saida::Carga { quem, casa, casas, cascos: talvez.then_some(n), ms: 0 },
        5 => Saida::Sonar { quem, casa, casas, achou: Some(talvez), ms: 0 },
        6 => Saida::Farol { quem, casa, ms: 0 },
        7 => Saida::Gaivota { quem, casas, navio, ms: 0 },
        8 => Saida::Carta { quem, carta: CartaVista::Aberta(s.escolhe(&CARTAS).unwrap()), ms: 0 },
        _ => Saida::Voo { tiro: 1, quem, casa: Some(casa), ms: 0, bala: None },
    }
}

#[test]
fn nenhuma_sequencia_de_mensagens_derruba_a_mare() {
    for semente in 0..150 {
        let mut s = Sorte::com_semente(semente);
        let mut mare = Mare::nova(NIVEIS[semente as usize % 3], Sorte::com_semente(semente + 1));
        if semente % 10 != 0 {
            mare.prepara();
        }
        for _ in 0..300 {
            mare.recebe(&qualquer_saida(&mut s));
            if s.chance(30) {
                match mare.joga() {
                    Entrada::Atirar { casa } => assert!((casa as usize) < CASAS),
                    Entrada::Disparar { giro, forca } => {
                        assert!(giro.abs() <= GIRO_MAX as f32 && (0.0..=1.0).contains(&forca), "{giro}, {forca}");
                    }
                    Entrada::Carta(j) => {
                        assert!(j.casa.is_none_or(|c| (c as usize) < CASAS));
                        assert!(j.casas.iter().flatten().all(|&c| (c as usize) < CASAS));
                    }
                    outra => panic!("jogada estranha: {outra:?}"),
                }
            }
            mare.defende(s.ate(256) as u8);
        }
    }
}
