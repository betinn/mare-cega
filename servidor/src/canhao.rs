//! O tiro de canhão: a conta da bala (gravidade, arrasto do ar e vento), o vento da partida
//! e a mira de quem quer acertar um ponto.
//!
//! A mesma conta está em `jogo/src/cena/canhao/balistica.ts`, onde serve só de prévia.
//! Quem decide onde a bala cai é sempre este arquivo.

use std::sync::OnceLock;

use crate::protocolo::{Bala, Nivel, Vento};
use crate::regras::LADO;
use crate::sorte::Sorte;

pub const PASSO: f64 = 1.0 / 120.0;
/// Do eixo do canhão até a boca.
const CANO: f64 = 1.3;
const G: f64 = 9.8;
/// Quanto o ar segura a bala e o quanto o vento a carrega.
const ARRASTO: f64 = 0.28;
const MAX_PASSOS: usize = 900;
/// Degraus da tabela de tiro.
const AMOSTRAS: usize = 96;

/// Eixo do canhão no mundo de quem atira: o mar rival tem o centro na origem, cada casa mede 1,
/// a linha 1 fica no fundo (z negativo) e a coluna A à esquerda (x negativo).
const EIXO: [f64; 3] = [0.0, 1.55, 12.1];
/// Até onde o canhão vira para cada lado, em radianos.
pub const GIRO_MAX: f64 = 0.74;

/// O voo dura o que a conta diz, dentro destes limites: curto demais não daria tempo de defender.
pub const VOO_MIN_MS: u32 = 1400;
pub const VOO_MAX_MS: u32 = 2400;

pub fn mistura(a: f64, b: f64, k: f64) -> f64 {
    a + (b - a) * k
}

/// Como a força (0 a 1) vira elevação, em radianos, e velocidade na boca do canhão.
pub fn carga(forca: f64) -> (f64, f64) {
    (mistura(22.0, 40.0, forca).to_radians(), mistura(6.4, 15.4, forca))
}

/// Onde e quando a bala toca a água.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pouso {
    pub x: f64,
    pub z: f64,
    /// Segundos de voo.
    pub tempo: f64,
}

impl Pouso {
    /// A casa em que caiu, ou nada se caiu fora do mar.
    pub fn casa(&self) -> Option<u8> {
        let lado = f64::from(LADO);
        let (col, lin) = ((self.x + lado / 2.0).floor(), (self.z + lado / 2.0).floor());
        ((0.0..lado).contains(&col) && (0.0..lado).contains(&lin)).then(|| lin as u8 * LADO + col as u8)
    }

    pub fn ms(&self) -> u32 {
        ((self.tempo * 1000.0).round() as u32).clamp(VOO_MIN_MS, VOO_MAX_MS)
    }
}

/// Centro da casa no mundo de quem atira.
pub fn centro(casa: u8) -> (f64, f64) {
    (f64::from(casa % LADO) - 4.5, f64::from(casa / LADO) - 4.5)
}

/// A bala no ar, um passo de cada vez.
#[derive(Clone, Copy, Debug)]
pub struct Bola {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    vx: f64,
    vy: f64,
    vz: f64,
}

impl Bola {
    /// Na boca do canhão. `giro` 0 aponta para z negativo; positivo vira à direita.
    pub fn sai(eixo: [f64; 3], giro: f64, elev: f64, vel: f64) -> Self {
        let ce = elev.cos();
        let (dx, dy, dz) = (giro.sin() * ce, elev.sin(), -giro.cos() * ce);
        let (x, y, z) = (eixo[0] + dx * CANO, eixo[1] + dy * CANO, eixo[2] + dz * CANO);
        Self { x, y, z, vx: dx * vel, vy: dy * vel, vz: dz * vel }
    }

    /// Anda `PASSO` segundos.
    pub fn anda(&mut self, vento: (f64, f64)) {
        self.vx += ARRASTO * (vento.0 - self.vx) * PASSO;
        self.vy += (-G - ARRASTO * self.vy) * PASSO;
        self.vz += ARRASTO * (vento.1 - self.vz) * PASSO;
        self.x += self.vx * PASSO;
        self.y += self.vy * PASSO;
        self.z += self.vz * PASSO;
    }
}

/// `giro` 0 aponta para o fundo do mar rival; positivo vira à direita. `vento` em casas por segundo.
pub fn voa(giro: f64, elev: f64, vel: f64, vento: (f64, f64)) -> Pouso {
    voa_de(EIXO, giro, elev, vel, vento)
}

/// O voo inteiro, de um canhão em qualquer lugar.
pub fn voa_de(eixo: [f64; 3], giro: f64, elev: f64, vel: f64, vento: (f64, f64)) -> Pouso {
    let mut b = Bola::sai(eixo, giro, elev, vel);
    let mut tempo = 0.0;
    for _ in 0..MAX_PASSOS {
        let a = b;
        b.anda(vento);
        if b.y <= 0.0 {
            // Ponto exato em que cruza a água.
            let k = a.y / (a.y - b.y);
            return Pouso { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, tempo: tempo + PASSO * k };
        }
        tempo += PASSO;
    }
    Pouso { x: b.x, z: b.z, tempo }
}

/// A tabela de tiro: o alcance sem vento de cada degrau de força, só no trecho em que
/// mais força leva mais longe.
fn regua() -> &'static [f64] {
    static TABELA: OnceLock<Vec<f64>> = OnceLock::new();
    TABELA.get_or_init(|| tabela(EIXO, carga))
}

/// O alcance de cada degrau de força, para um canhão nesta altura e com esta carga.
pub fn tabela(eixo: [f64; 3], carga: fn(f64) -> (f64, f64)) -> Vec<f64> {
    let mut alcances: Vec<f64> = Vec::with_capacity(AMOSTRAS + 1);
    for i in 0..=AMOSTRAS {
        let (elev, vel) = carga(i as f64 / AMOSTRAS as f64);
        let p = voa_de(eixo, 0.0, elev, vel, (0.0, 0.0));
        let alcance = (p.x - eixo[0]).hypot(p.z - eixo[2]);
        if alcances.last().is_some_and(|&ultimo| alcance <= ultimo) {
            break;
        }
        alcances.push(alcance);
    }
    alcances
}

/// O menor e o maior alcance do canhão sem vento, medidos na água a partir do eixo.
pub fn alcances() -> (f64, f64) {
    let a = regua();
    (a[0], a[a.len() - 1])
}

/// Força (0 a 1) que leva a bala a esse alcance, sem vento.
pub fn forca_para(alcance: f64) -> f64 {
    forca_na(regua(), alcance)
}

/// O mesmo, em qualquer tabela de tiro.
pub fn forca_na(a: &[f64], alcance: f64) -> f64 {
    let ultimo = a.len() - 1;
    // Alcance que não é número fica no mais curto.
    let degrau = if alcance.is_nan() || alcance <= a[0] {
        0.0
    } else if alcance >= a[ultimo] {
        ultimo as f64
    } else {
        let j = a.partition_point(|&r| r <= alcance);
        (j - 1) as f64 + (alcance - a[j - 1]) / (a[j] - a[j - 1])
    };
    degrau / AMOSTRAS as f64
}

/// Giro e força que levam a bala ao ponto com este vento, até onde o canhão alcança.
pub fn mira(x: f64, z: f64, vento: (f64, f64)) -> (f32, f32) {
    let (mut ax, mut az) = (x, z);
    let mut achada = (0.0, 0.0);
    for _ in 0..5 {
        let giro = (ax - EIXO[0]).atan2(EIXO[2] - az).clamp(-GIRO_MAX, GIRO_MAX);
        let forca = forca_para((ax - EIXO[0]).hypot(az - EIXO[2]));
        achada = (giro, forca);
        let (elev, vel) = carga(forca);
        let p = voa(giro, elev, vel, vento);
        // Corrige a mira pelo tanto que o vento desviou.
        ax += x - p.x;
        az += z - p.z;
    }
    (achada.0 as f32, achada.1 as f32)
}

/// O tempo que faz numa partida de canhão.
struct Tempo {
    /// Faixa de força do vento, em casas por segundo.
    de: f64,
    ate: f64,
    /// Quanto o vento vira (radianos) e muda de força entre um tiro e outro.
    vira: f64,
    oscila: f64,
    /// Rajada que só aparece depois do disparo.
    rajada: f64,
    /// Espalhamento do próprio canhão: giro (radianos) e pólvora (fração).
    giro: f64,
    polvora: f64,
}

fn tempo_de(nivel: Nivel) -> Tempo {
    match nivel {
        Nivel::Calmaria => {
            Tempo { de: 0.0, ate: 0.0, vira: 0.0, oscila: 0.0, rajada: 0.0, giro: 0.004, polvora: 0.004 }
        }
        Nivel::Ressaca => Tempo { de: 1.6, ate: 4.4, vira: 0.2, oscila: 0.5, rajada: 0.0, giro: 0.005, polvora: 0.005 },
        Nivel::Tormenta => {
            Tempo { de: 4.2, ate: 7.4, vira: 0.42, oscila: 0.9, rajada: 0.55, giro: 0.007, polvora: 0.007 }
        }
    }
}

/// O vento de uma partida. Vale igual para os dois lados, cada um no seu mundo.
pub struct Ares {
    tempo: Tempo,
    rumo: f64,
    forca: f64,
}

impl Ares {
    pub fn novo(nivel: Nivel, sorte: &mut Sorte) -> Self {
        let tempo = tempo_de(nivel);
        let rumo = sorte.fracao() * std::f64::consts::TAU;
        let forca = mistura(tempo.de, tempo.ate, sorte.fracao());
        Self { tempo, rumo, forca }
    }

    /// O vento que os jogadores veem.
    pub fn vento(&self) -> Vento {
        Vento { x: (self.rumo.cos() * self.forca) as f32, z: (self.rumo.sin() * self.forca) as f32 }
    }

    /// Entre um tiro e outro o vento muda um pouco.
    pub fn vira(&mut self, sorte: &mut Sorte) {
        let t = &self.tempo;
        self.rumo += mistura(-t.vira, t.vira, sorte.fracao());
        self.forca = (self.forca + mistura(-t.oscila, t.oscila, sorte.fracao())).clamp(t.de, t.ate);
    }

    /// O disparo como sai de verdade, com o espalhamento do canhão e a rajada, e onde ele cai.
    pub fn dispara(&self, giro: f32, forca: f32, sorte: &mut Sorte) -> (Bala, Pouso) {
        let t = &self.tempo;
        let (elev, vel) = carga(forca.into());
        let visto = self.vento();
        let bala = Bala {
            giro: (f64::from(giro) + sorte.sino() * t.giro) as f32,
            elev: elev as f32,
            vel: (vel * (1.0 + sorte.sino() * t.polvora)) as f32,
            vento: Vento {
                x: (f64::from(visto.x) + sorte.sino() * t.rajada) as f32,
                z: (f64::from(visto.z) + sorte.sino() * t.rajada) as f32,
            },
        };
        // A conta usa os números que vão para o navegador: a bala que ele desenha é esta.
        let vento = (bala.vento.x.into(), bala.vento.z.into());
        (bala, voa(bala.giro.into(), bala.elev.into(), bala.vel.into(), vento))
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    fn perto(a: f64, b: f64, folga: f64) -> bool {
        (a - b).abs() <= folga
    }

    #[test]
    fn a_tabela_de_tiro_bate_com_a_do_navegador() {
        // Números medidos em jogo/src/cena/canhao/balistica.ts.
        let (min, max) = alcances();
        assert!(perto(min, 6.11, 0.01), "min {min}");
        assert!(perto(max, 19.74, 0.01), "max {max}");
        let (elev, vel) = carga(forca_para(12.0));
        assert!(perto(elev.to_degrees(), 30.9, 0.1), "elev {}", elev.to_degrees());
        let p = voa(0.0, elev, vel, (0.0, 0.0));
        assert!(perto(EIXO[2] - p.z, 12.0, 0.01) && perto(p.x, 0.0, 1e-9));
        assert!(perto(p.tempo, 1.42, 0.01), "tempo {}", p.tempo);
    }

    #[test]
    fn o_vento_carrega_a_bala() {
        let (elev, vel) = carga(forca_para(12.0));
        let de_lado = voa(0.0, elev, vel, (4.0, 0.0));
        assert!(perto(de_lado.x, 1.0, 0.02), "desvio {}", de_lado.x);
        let contra = voa(0.0, elev, vel, (0.0, 4.0));
        let a_favor = voa(0.0, elev, vel, (0.0, -4.0));
        assert!(perto(EIXO[2] - contra.z, 11.0, 0.02) && perto(EIXO[2] - a_favor.z, 13.0, 0.02));
    }

    #[test]
    fn a_mira_acha_todas_as_casas_sem_vento_e_com_vento_medio() {
        for vento in [(0.0, 0.0), (3.0, -2.0), (-2.5, 3.0)] {
            for casa in 0..100u8 {
                let (x, z) = centro(casa);
                let (giro, forca) = mira(x, z, vento);
                assert!(f64::from(giro).abs() <= GIRO_MAX && (0.0..=1.0).contains(&forca));
                let (elev, vel) = carga(forca.into());
                let p = voa(giro.into(), elev, vel, vento);
                assert_eq!(p.casa(), Some(casa), "vento {vento:?}: caiu em ({}, {})", p.x, p.z);
            }
        }
    }

    #[test]
    fn fora_do_mar_nao_e_casa() {
        let casa = |x, z| Pouso { x, z, tempo: 1.0 }.casa();
        assert_eq!(casa(-4.99, -4.99), Some(0));
        assert_eq!(casa(4.99, 4.99), Some(99));
        assert_eq!(casa(-4.5, 4.5), Some(90));
        assert_eq!(casa(-5.01, 0.0), None);
        assert_eq!(casa(0.0, 5.0), None);
        assert_eq!(casa(f64::NAN, 0.0), None);
    }

    #[test]
    fn o_vento_fica_na_faixa_do_nivel() {
        let mut sorte = Sorte::com_semente(11);
        for (nivel, de, ate) in [(Nivel::Calmaria, 0.0, 0.0), (Nivel::Ressaca, 1.6, 4.4), (Nivel::Tormenta, 4.2, 7.4)] {
            let mut ares = Ares::novo(nivel, &mut sorte);
            for _ in 0..200 {
                let v = ares.vento();
                let forca = f64::from(v.x).hypot(v.z.into());
                assert!((de - 1e-4..=ate + 1e-4).contains(&forca), "{nivel:?}: {forca}");
                ares.vira(&mut sorte);
            }
        }
    }

    #[test]
    fn o_espalhamento_e_pequeno() {
        let mut sorte = Sorte::com_semente(5);
        let ares = Ares::novo(Nivel::Calmaria, &mut sorte);
        let (x, z) = centro(45);
        let (giro, forca) = mira(x, z, (0.0, 0.0));
        let na_casa = (0..400).filter(|_| ares.dispara(giro, forca, &mut sorte).1.casa() == Some(45)).count();
        assert!(na_casa >= 392, "só {na_casa} de 400 na casa visada");
    }
}
