//! A partida da Tempestade: cinco barcos que navegam sozinhos, balas, minas e o mar que se fecha.
//! Sem rede e sem relógio de verdade: quem chama `tique` 20 vezes por segundo é `arena.rs`.
//!
//! O mundo tem o centro em (0, 0). Rumo e giro 0 apontam para z negativo; positivo vira à direita.

use std::f64::consts::{PI, TAU};
use std::sync::OnceLock;

use crate::canhao::{Bola, forca_na, mistura, tabela, voa_de};
use crate::protocolo::{Causa, Codigo, Colocado, Instante, MinaVista, NauVista, Nivel, Saida};
use crate::sorte::Sorte;

pub const LUGARES: usize = 5;
pub const TIQUE_MS: u64 = 50;
/// Um retrato do mar a cada tantos tiques: 5 por segundo.
pub const RETRATO: u32 = 4;
const DT: f64 = 0.05;
/// Passos de bala (1/120 s) em cada tique.
const PASSOS: usize = 6;

const fn tiques(ms: u32) -> u32 {
    ms / TIQUE_MS as u32
}

/// Contagem antes de os canhões liberarem.
pub const LARGADA: u32 = tiques(3500);
pub const VIDA: u8 = 5;
pub const RECARGA: u32 = tiques(2400);

/// Altura do eixo do canhão sobre a água.
const ALTURA: f64 = 2.3;
/// Meio comprimento, meia boca e altura do casco que a bala acerta.
const MEIO: f64 = 2.5;
const BOCA: f64 = 0.95;
const COSTADO: f64 = 1.8;

/// Discos do casco, da popa à proa, e a distância mínima entre os de dois barcos.
const DISCOS: [f64; 3] = [-1.8, 0.0, 1.8];
const FOLGA: f64 = 2.7;

/// Tempo de um barco ir a pique.
const PIQUE: u32 = tiques(6000);

const VELOCIDADE: f64 = 1.7;
/// Quanto do andar sobra com cada vida, de 0 a 5.
const FOLEGO: [f64; 6] = [0.0, 0.5, 0.62, 0.74, 0.87, 1.0];
const GUINADA: f64 = 0.42;

pub const RAIO: f64 = 23.0;
const RAIO_FINAL: f64 = 8.0;
/// Segundos depois da largada: começa a fechar, chega ao raio final, volta a fechar, some.
const FECHA: [f64; 4] = [10.0, 80.0, 95.0, 115.0];
/// Fora do mar calmo cai um raio no barco, primeiro com aviso, depois sem parar.
const RAIO_AVISO: u32 = tiques(4000);
const RAIO_REPETE: u32 = tiques(4500);

const MINA_ESPERA: u32 = tiques(9000);
const MINA_ARMA: u32 = tiques(1500);
const MINA_DURA: u32 = tiques(26_000);
const MINA_PERTO: f64 = 3.6;
const MINAS: usize = 4;
const MINA_CASCO: f64 = 0.45;
const MINA_ALVO: f64 = 0.9;

/// Como a força (0 a 1) vira elevação e velocidade. Mais raso e mais rápido que o do duelo:
/// o alvo anda, e perto o cano abaixa.
pub fn carga(forca: f64) -> (f64, f64) {
    (mistura(-10.0, 36.0, forca).to_radians(), mistura(4.5, 16.5, forca))
}

fn regua() -> &'static [f64] {
    static TABELA: OnceLock<Vec<f64>> = OnceLock::new();
    TABELA.get_or_init(|| tabela([0.0, ALTURA, 0.0], carga))
}

/// O tiro mais curto e o mais longo.
pub fn alcances() -> (f64, f64) {
    let a = regua();
    (a[0], a[a.len() - 1])
}

fn rumo_para(dx: f64, dz: f64) -> f64 {
    dx.atan2(-dz)
}

/// Diferença entre dois rumos, de -π a π.
fn volta(a: f64) -> f64 {
    (a + PI).rem_euclid(TAU) - PI
}

fn curto(v: f64) -> f32 {
    ((v * 1000.0).round() / 1000.0) as f32
}

#[derive(Clone, Debug)]
pub struct Nau {
    pub x: f64,
    pub z: f64,
    pub rumo: f64,
    pub vel: f64,
    guina: f64,
    pub vida: u8,
    /// Colocação de quem afundou, ou 1 para quem venceu.
    pub lugar: u8,
    /// Tique em que o casco afundado some de vez.
    some_em: u32,
    /// Para onde o piloto vai, e até quando.
    ponto: (f64, f64),
    ponto_ate: u32,
    recarrega: u32,
    /// Tiques até o próximo raio, contados só fora do mar calmo.
    raio_em: u32,
    mina_em: u32,
    tiros: u16,
    acertos: u16,
    afundou: u8,
    /// Artilheiro automático: alvo e hora do próximo disparo.
    alvo: Option<usize>,
    bot_em: u32,
}

struct BalaNoAr {
    id: u32,
    de: usize,
    bola: Bola,
}

struct Mina {
    id: u32,
    de: usize,
    x: f64,
    z: f64,
    arma: u32,
    some: u32,
}

pub struct Mar {
    pub k: u32,
    pub naus: Vec<Nau>,
    balas: Vec<BalaNoAr>,
    minas: Vec<Mina>,
    /// Onde a tempestade termina de fechar.
    foco: (f64, f64),
    olho: (f64, f64, f64),
    vivos: u8,
    ids: u32,
    sorte: Sorte,
    /// O que aconteceu desde a última entrega. Vai igual para todos.
    pub saidas: Vec<Saida>,
}

impl Mar {
    pub fn novo(mut sorte: Sorte) -> Self {
        let roda = sorte.fracao() * TAU;
        let naus = (0..LUGARES)
            .map(|i| {
                let a = roda + TAU * i as f64 / LUGARES as f64;
                let (x, z) = (a.sin() * 14.5, -a.cos() * 14.5);
                Nau {
                    x,
                    z,
                    // De lado para o centro: todos começam com o mesmo alvo à vista.
                    rumo: volta(a + PI / 2.0),
                    vel: VELOCIDADE,
                    guina: 0.0,
                    vida: VIDA,
                    lugar: 0,
                    some_em: 0,
                    ponto: (0.0, 0.0),
                    ponto_ate: 0,
                    recarrega: 0,
                    raio_em: RAIO_AVISO,
                    mina_em: 0,
                    tiros: 0,
                    acertos: 0,
                    afundou: 0,
                    alvo: None,
                    bot_em: LARGADA + tiques(800) + sorte.ate(tiques(2500) as usize) as u32,
                }
            })
            .collect();
        let (a, d) = (sorte.fracao() * TAU, sorte.fracao().sqrt() * 8.0);
        Self {
            k: 0,
            naus,
            balas: Vec::new(),
            minas: Vec::new(),
            foco: (a.sin() * d, a.cos() * d),
            olho: (0.0, 0.0, RAIO),
            vivos: LUGARES as u8,
            ids: 0,
            sorte,
            saidas: Vec::new(),
        }
    }

    pub fn acabou(&self) -> bool {
        self.vivos <= 1
    }

    /// Ainda há casco ali: navega, ou está indo a pique.
    fn ocupa(&self, i: usize) -> bool {
        self.vivo(i) || self.k < self.naus[i].some_em
    }

    pub fn vivo(&self, i: usize) -> bool {
        self.naus[i].vida > 0
    }

    /// Centro e raio do mar calmo.
    pub fn olho(&self) -> (f64, f64, f64) {
        self.olho
    }

    // ── O que os jogadores pedem ────────────────────────────────────

    pub fn fogo(&mut self, i: usize, giro: f64, alcance: f64) -> Result<(), Codigo> {
        if !giro.is_finite() || !alcance.is_finite() || giro.abs() > 1e4 {
            return Err(Codigo::MiraInvalida);
        }
        if self.acabou() || !self.vivo(i) || self.k < LARGADA || self.k < self.naus[i].recarrega {
            return Err(Codigo::ForaDeHora);
        }
        let (min, max) = alcances();
        let (elev, vel) = carga(forca_na(regua(), alcance.clamp(min, max)));
        // Um nada de espalhamento: dois tiros iguais não caem no mesmo ponto.
        let giro = volta(giro) + self.sorte.sino() * 0.004;
        let vel = vel * (1.0 + self.sorte.sino() * 0.004);
        let id = self.novo_id();
        let nau = &mut self.naus[i];
        nau.recarrega = self.k + RECARGA;
        nau.tiros += 1;
        // A conta usa os números que vão para o navegador: a bala que ele desenha é esta.
        let (x, z, giro, elev, vel) = (curto(nau.x), curto(nau.z), giro as f32, elev as f32, vel as f32);
        let bola = Bola::sai([x.into(), ALTURA, z.into()], giro.into(), elev.into(), vel.into());
        self.balas.push(BalaNoAr { id, de: i, bola });
        self.saidas.push(Saida::Bala { id, de: i as u8, k: self.k, x, z, giro, elev, vel });
        Ok(())
    }

    pub fn mina(&mut self, i: usize, x: f64, z: f64) -> Result<(), Codigo> {
        if self.acabou() || self.vivo(i) || self.k < self.naus[i].mina_em {
            return Err(Codigo::ForaDeHora);
        }
        let (cx, cz, r) = self.olho;
        // `!(a < b)` também recusa o que não é número.
        let dentro = (x - cx).hypot(z - cz) < r;
        let perto = self.naus.iter().any(|n| n.vida > 0 && (n.x - x).hypot(n.z - z) < MINA_PERTO);
        if !dentro || perto || self.minas.len() >= MINAS {
            return Err(Codigo::CasaInvalida);
        }
        let id = self.novo_id();
        self.naus[i].mina_em = self.k + MINA_ESPERA;
        let mina = Mina { id, de: i, x, z, arma: self.k + MINA_ARMA, some: self.k + MINA_DURA };
        self.saidas.push(Saida::Mina(mina.vista()));
        self.minas.push(mina);
        Ok(())
    }

    fn novo_id(&mut self) -> u32 {
        self.ids += 1;
        self.ids
    }

    // ── O tempo passa ───────────────────────────────────────────────

    pub fn tique(&mut self) {
        if self.acabou() {
            return;
        }
        self.k += 1;
        self.fecha();
        for i in 0..LUGARES {
            if self.vivo(i) {
                self.pilota(i);
            }
        }
        self.afasta();
        self.troveja();
        self.anda_balas();
        self.anda_minas();
        if self.k.is_multiple_of(RETRATO) {
            let agora = self.instante();
            self.saidas.push(Saida::Mar(agora));
        }
    }

    fn fecha(&mut self) {
        let t = f64::from(self.k.saturating_sub(LARGADA)) * DT;
        let trecho = |a: f64, b: f64| ((t - a) / (b - a)).clamp(0.0, 1.0);
        let k = trecho(FECHA[0], FECHA[1]);
        let r = mistura(RAIO, RAIO_FINAL, k) - RAIO_FINAL * trecho(FECHA[2], FECHA[3]);
        self.olho = (self.foco.0 * k, self.foco.1 * k, r);
    }

    /// O piloto escolhe um ponto do mar calmo, vai até ele e desvia dos outros. Sempre em curva.
    fn pilota(&mut self, i: usize) {
        let (cx, cz, r) = self.olho;
        let nau = &self.naus[i];
        let (x, z) = (nau.x, nau.z);
        if self.k >= nau.ponto_ate || (nau.ponto.0 - x).hypot(nau.ponto.1 - z) < 3.0 {
            let (a, d) = (self.sorte.fracao() * TAU, (0.15 + 0.85 * self.sorte.fracao()).sqrt() * (r - 2.5).max(2.0));
            let dura = 4000 + self.sorte.ate(4500) as u32;
            let nau = &mut self.naus[i];
            nau.ponto = (cx + a.sin() * d, cz + a.cos() * d);
            nau.ponto_ate = self.k + tiques(dura);
        }
        let nau = &self.naus[i];
        let (px, pz) = (nau.ponto.0 - x, nau.ponto.1 - z);
        let d = px.hypot(pz).max(0.1);
        let (mut vx, mut vz) = (px / d, pz / d);
        // Perto da borda, para dentro.
        let (bx, bz) = (cx - x, cz - z);
        let borda = bx.hypot(bz).max(0.1);
        let aperto = ((borda - (r - 4.0)) / 4.0).clamp(0.0, 2.0) * 2.0;
        vx += bx / borda * aperto;
        vz += bz / borda * aperto;
        // Longe dos outros cascos, contando para onde eles vão.
        for (j, n) in self.naus.iter().enumerate() {
            if j == i || !self.ocupa(j) {
                continue;
            }
            let (ox, oz) = (x - n.x - n.rumo.sin() * 1.5, z - n.z + n.rumo.cos() * 1.5);
            let o = ox.hypot(oz).max(0.1);
            let foge = ((7.0 - o) / 7.0).max(0.0) * 3.0;
            vx += ox / o * foge;
            vz += oz / o * foge;
        }
        let nau = &mut self.naus[i];
        let quer = (volta(rumo_para(vx, vz) - nau.rumo) * 1.1).clamp(-GUINADA, GUINADA);
        nau.guina += (quer - nau.guina).clamp(-0.5 * DT, 0.5 * DT);
        let passo = VELOCIDADE * FOLEGO[usize::from(nau.vida.min(VIDA))];
        nau.vel += (passo - nau.vel).clamp(-0.6 * DT, 0.6 * DT);
        nau.rumo = volta(nau.rumo + nau.guina * DT);
        nau.x += nau.rumo.sin() * nau.vel * DT;
        nau.z -= nau.rumo.cos() * nau.vel * DT;
    }

    /// Dois cascos não ocupam o mesmo lugar: escorregam para os lados, sem dano.
    /// Cada casco são três discos ao longo do comprimento; valem os dois mais próximos.
    fn afasta(&mut self) {
        for i in 0..LUGARES {
            for j in i + 1..LUGARES {
                // Quem está indo a pique não sai do lugar, e os outros não passam por cima.
                let (vi, vj) = (self.vivo(i), self.vivo(j));
                if !(vi || vj) || !self.ocupa(i) || !self.ocupa(j) {
                    continue;
                }
                let (a, b) = (&self.naus[i], &self.naus[j]);
                let pares = DISCOS.iter().flat_map(|&p| DISCOS.iter().map(move |&q| (a.no_eixo(p), b.no_eixo(q))));
                let entre = pares.map(|((ax, az), (bx, bz))| (bx - ax, bz - az));
                let Some((dx, dz)) = entre.min_by(|p, q| p.0.hypot(p.1).total_cmp(&q.0.hypot(q.1))) else { continue };
                let d = dx.hypot(dz).max(0.01);
                let e = ((FOLGA - d) * 0.5).clamp(0.0, 0.1);
                if vi {
                    self.naus[i].x -= dx / d * e;
                    self.naus[i].z -= dz / d * e;
                }
                if vj {
                    self.naus[j].x += dx / d * e;
                    self.naus[j].z += dz / d * e;
                }
            }
        }
    }

    fn troveja(&mut self) {
        let (cx, cz, r) = self.olho;
        for i in 0..LUGARES {
            if self.acabou() {
                return;
            }
            let nau = &mut self.naus[i];
            if nau.vida == 0 {
                continue;
            }
            if (nau.x - cx).hypot(nau.z - cz) <= r {
                // Voltou ao mar calmo: o aviso recomeça.
                nau.raio_em = nau.raio_em.max(RAIO_AVISO);
                continue;
            }
            nau.raio_em -= 1;
            if nau.raio_em == 0 {
                nau.raio_em = RAIO_REPETE;
                let p = [nau.x, 1.5, nau.z];
                self.fere(i, None, Causa::Raio, 0, p);
            }
        }
    }

    fn anda_balas(&mut self) {
        let mut balas = std::mem::take(&mut self.balas);
        balas.retain_mut(|b| {
            for _ in 0..PASSOS {
                b.bola.anda((0.0, 0.0));
                let Bola { x, y, z, .. } = b.bola;
                if let Some(alvo) = (0..LUGARES).find(|&n| n != b.de && self.naus[n].acerta(x, y, z)) {
                    self.fere(alvo, Some(b.de), Causa::Bala, b.id, [x, y, z]);
                    return false;
                }
                if y <= 0.4
                    && let Some(m) = self.minas.iter().position(|m| (m.x - x).hypot(m.z - z) < MINA_ALVO)
                {
                    let id = self.minas.swap_remove(m).id;
                    self.saidas.push(Saida::MinaFim { id, estouro: true });
                    return false;
                }
                if y <= 0.0 {
                    return false;
                }
            }
            true
        });
        self.balas = balas;
    }

    fn anda_minas(&mut self) {
        let (cx, cz, r) = self.olho;
        let mut minas = std::mem::take(&mut self.minas);
        minas.retain(|m| {
            if self.k >= m.some || (m.x - cx).hypot(m.z - cz) > r {
                self.saidas.push(Saida::MinaFim { id: m.id, estouro: false });
                return false;
            }
            let pisa = |n: &Nau| n.vida > 0 && n.encosta(m.x, m.z, MINA_CASCO);
            match self.naus.iter().position(pisa) {
                Some(alvo) if self.k >= m.arma => {
                    self.fere(alvo, Some(m.de), Causa::Mina, m.id, [m.x, 0.3, m.z]);
                    false
                }
                _ => true,
            }
        });
        self.minas = minas;
    }

    fn fere(&mut self, alvo: usize, de: Option<usize>, causa: Causa, id: u32, [x, y, z]: [f64; 3]) {
        if self.acabou() || !self.vivo(alvo) {
            return;
        }
        let nau = &mut self.naus[alvo];
        nau.vida -= 1;
        let vida = nau.vida;
        let por = de.map(|d| d as u8);
        self.saidas.push(Saida::Impacto {
            causa,
            id,
            de: por,
            alvo: alvo as u8,
            vida,
            x: curto(x),
            y: curto(y),
            z: curto(z),
        });
        if let (Some(d), Causa::Bala) = (de, causa) {
            self.naus[d].acertos += 1;
        }
        if vida > 0 {
            return;
        }
        if let Some(d) = de {
            self.naus[d].afundou += 1;
        }
        let nau = &mut self.naus[alvo];
        nau.lugar = self.vivos;
        nau.vel = 0.0;
        nau.guina = 0.0;
        nau.some_em = self.k + PIQUE;
        nau.mina_em = self.k + PIQUE;
        nau.bot_em = self.k + tiques(9000);
        self.vivos -= 1;
        self.saidas.push(Saida::Afundou { alvo: alvo as u8, por, causa, lugar: nau.lugar });
        if self.acabou() {
            if let Some(n) = self.naus.iter_mut().find(|n| n.vida > 0) {
                n.lugar = 1;
            }
            let ordem = self.podio();
            self.saidas.push(Saida::Podio { ordem });
        }
    }

    // ── Bots ────────────────────────────────────────────────────────

    /// O artilheiro automático deste lugar. Vê o mesmo que uma pessoa vê, e erra como ela.
    pub fn bot(&mut self, i: usize, nivel: Nivel) {
        if self.acabou() || self.k < LARGADA || self.k < self.naus[i].bot_em {
            return;
        }
        if !self.vivo(i) {
            return self.bot_mina(i);
        }
        // Erro da mira, em casas a 12 de distância, e a demora além da recarga.
        let (erro, demora) = match nivel {
            Nivel::Calmaria => (5.2, 4400),
            Nivel::Ressaca => (3.9, 3200),
            Nivel::Tormenta => (2.7, 2500),
        };
        let espera = tiques(300) + self.sorte.ate(tiques(demora) as usize) as u32;
        self.naus[i].bot_em = self.k + RECARGA + espera;
        let (min, max) = alcances();
        let longe = |s: &Self, j: usize| (s.naus[j].x - s.naus[i].x).hypot(s.naus[j].z - s.naus[i].z);
        let serve = |s: &Self, j: usize| j != i && s.vivo(j) && (min..max).contains(&longe(s, j));
        // Fica no mesmo alvo quase sempre; quando troca, sorteia entre os que alcança, com gosto pelos de perto.
        let mantem = self.naus[i].alvo.filter(|&j| serve(self, j)).filter(|_| self.sorte.chance(75));
        let alvo = mantem.or_else(|| {
            let quais: Vec<usize> = (0..LUGARES).filter(|&j| serve(self, j)).collect();
            let (a, b) = (self.sorte.escolhe(&quais)?, self.sorte.escolhe(&quais)?);
            Some(if longe(self, a) < longe(self, b) { a } else { b })
        });
        self.naus[i].alvo = alvo;
        let Some(alvo) = alvo else {
            self.naus[i].bot_em = self.k + tiques(500);
            return;
        };
        let (x, z) = (self.naus[i].x, self.naus[i].z);
        let mut tempo = 1.0;
        let mut p = (0.0, 0.0);
        for _ in 0..3 {
            p = self.naus[alvo].daqui_a(tempo);
            let (elev, vel) = carga(forca_na(regua(), (p.0 - x).hypot(p.1 - z)));
            tempo = voa_de([0.0, ALTURA, 0.0], 0.0, elev, vel, (0.0, 0.0)).tempo;
        }
        let treme = erro * (0.4 + (p.0 - x).hypot(p.1 - z) / 20.0);
        p.0 += self.sorte.sino() * treme;
        p.1 += self.sorte.sino() * treme;
        let _ = self.fogo(i, rumo_para(p.0 - x, p.1 - z), (p.0 - x).hypot(p.1 - z));
    }

    fn bot_mina(&mut self, i: usize) {
        self.naus[i].bot_em = self.k + tiques(16_000) + self.sorte.ate(tiques(9000) as usize) as u32;
        let vivos: Vec<usize> = (0..LUGARES).filter(|&j| self.vivo(j)).collect();
        let Some(alvo) = self.sorte.escolhe(&vivos) else { return };
        let p = self.naus[alvo].daqui_a(4.0);
        let (dx, dz) = (self.sorte.sino() * 1.5, self.sorte.sino() * 1.5);
        let _ = self.mina(i, p.0 + dx, p.1 + dz);
    }

    // ── Retratos ────────────────────────────────────────────────────

    pub fn instante(&self) -> Instante {
        let (cx, cz, r) = self.olho;
        Instante {
            k: self.k,
            olho: [curto(cx), curto(cz), curto(r)],
            n: self.naus.iter().map(|n| [n.x, n.z, n.rumo, n.vel, n.guina].map(curto)).collect(),
        }
    }

    pub fn retrato(&self, eu: usize) -> Saida {
        Saida::Arena {
            eu: eu as u8,
            largada: LARGADA,
            naus: self.naus.iter().map(|n| NauVista { vida: n.vida, lugar: n.lugar }).collect(),
            minas: self.minas.iter().map(Mina::vista).collect(),
            agora: self.instante(),
        }
    }

    pub fn podio(&self) -> Vec<Colocado> {
        let mut ordem: Vec<Colocado> = (self.naus.iter().enumerate())
            .map(|(i, n)| Colocado {
                i: i as u8,
                lugar: n.lugar,
                tiros: n.tiros,
                acertos: n.acertos,
                afundou: n.afundou,
            })
            .collect();
        ordem.sort_by_key(|c| c.lugar);
        ordem
    }
}

impl Mina {
    fn vista(&self) -> MinaVista {
        MinaVista { id: self.id, de: self.de as u8, x: curto(self.x), z: curto(self.z) }
    }
}

impl Nau {
    /// Ponto do eixo do barco, a tanto do meio: positivo é para a proa.
    fn no_eixo(&self, ao: f64) -> (f64, f64) {
        (self.x + self.rumo.sin() * ao, self.z - self.rumo.cos() * ao)
    }

    /// O ponto no casco: quanto para a proa e quanto para o lado.
    fn no_casco(&self, x: f64, z: f64) -> (f64, f64) {
        let (dx, dz) = (x - self.x, z - self.z);
        let (s, c) = self.rumo.sin_cos();
        (dx * s - dz * c, dx * c + dz * s)
    }

    fn encosta(&self, x: f64, z: f64, folga: f64) -> bool {
        let (ao_longo, ao_lado) = self.no_casco(x, z);
        // A proa e a popa afinam.
        let ponta = (ao_longo.abs() / MEIO).min(1.0);
        ao_longo.abs() <= MEIO + folga && ao_lado.abs() <= BOCA * (1.0 - 0.45 * ponta * ponta) + folga
    }

    fn acerta(&self, x: f64, y: f64, z: f64) -> bool {
        self.vida > 0 && y <= COSTADO && self.encosta(x, z, 0.12)
    }

    /// Onde estará em `t` segundos se seguir a mesma curva.
    fn daqui_a(&self, t: f64) -> (f64, f64) {
        let meio = self.rumo + self.guina * t / 2.0;
        (self.x + meio.sin() * self.vel * t, self.z - meio.cos() * self.vel * t)
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    fn ate_o_fim(semente: u64, nivel: Nivel) -> Mar {
        let mut mar = Mar::novo(Sorte::com_semente(semente));
        while !mar.acabou() {
            mar.tique();
            for i in 0..LUGARES {
                mar.bot(i, nivel);
            }
            assert!(mar.k < 20 * 200, "a partida não acaba");
        }
        mar
    }

    /// Deixa o atirador 0 e o alvo 1 parados, com o resto longe.
    fn alinha(distancia: f64) -> Mar {
        let mut mar = Mar::novo(Sorte::com_semente(3));
        mar.k = LARGADA;
        for (i, n) in mar.naus.iter_mut().enumerate() {
            (n.x, n.z, n.rumo) = (40.0 * i as f64 + 100.0, 100.0, PI / 2.0);
        }
        (mar.naus[0].x, mar.naus[0].z) = (0.0, 0.0);
        (mar.naus[1].x, mar.naus[1].z) = (0.0, -distancia);
        mar
    }

    fn voam(mar: &mut Mar) {
        while !mar.balas.is_empty() {
            mar.anda_balas();
        }
    }

    #[test]
    fn toda_partida_acaba_com_um_so_no_mar() {
        for semente in 0..40 {
            let mar = ate_o_fim(semente, Nivel::Ressaca);
            assert_eq!(mar.naus.iter().filter(|n| n.vida > 0).count(), 1);
            let lugares: Vec<u8> = mar.podio().iter().map(|c| c.lugar).collect();
            assert_eq!(lugares, [1, 2, 3, 4, 5]);
        }
    }

    #[test]
    fn sem_nenhum_tiro_a_tempestade_decide() {
        let mut mar = Mar::novo(Sorte::com_semente(8));
        while !mar.acabou() {
            mar.tique();
            assert!(mar.k < 20 * 155, "a tempestade não fechou");
        }
    }

    #[test]
    fn a_bala_cai_onde_se_mira() {
        let (min, max) = alcances();
        assert!(min < 4.2 && max > 21.0, "{min} a {max}");
        for d in [5.0, 8.0, 12.0, 16.0, 20.0] {
            let (elev, vel) = carga(forca_na(regua(), d));
            let p = voa_de([0.0, ALTURA, 0.0], 0.0, elev, vel, (0.0, 0.0));
            assert!((-p.z - d).abs() < 0.02, "a {d} caiu em {}", -p.z);
        }
    }

    #[test]
    fn a_tabela_bate_com_a_do_navegador() {
        // Números medidos em jogo/src/cena/canhao/balistica.ts, com a carga da Tempestade.
        let (min, max) = alcances();
        assert!((min - 3.694).abs() < 0.001 && (max - 22.519).abs() < 0.001, "{min} a {max}");
    }

    #[test]
    fn cinco_tiros_afundam_e_cada_um_deixa_mais_lento() {
        let mut mar = alinha(12.0);
        let mut antes = f64::MAX;
        for resta in (0..VIDA).rev() {
            mar.naus[0].recarrega = 0;
            mar.fogo(0, 0.0, 12.0).unwrap();
            voam(&mut mar);
            assert_eq!(mar.naus[1].vida, resta);
            let folego = FOLEGO[usize::from(resta)];
            assert!(folego < antes);
            antes = folego;
        }
        assert_eq!((mar.naus[1].lugar, mar.naus[0].afundou, mar.naus[0].acertos), (5, 1, 5));
        assert!(mar.saidas.iter().any(|s| matches!(s, Saida::Afundou { alvo: 1, por: Some(0), lugar: 5, .. })));
        assert!(!mar.acabou());
    }

    #[test]
    fn atira_para_qualquer_lado() {
        for passo in 0..16 {
            let giro = TAU * f64::from(passo) / 16.0;
            let mut mar = alinha(10.0);
            (mar.naus[1].x, mar.naus[1].z) = (giro.sin() * 10.0, -giro.cos() * 10.0);
            mar.fogo(0, giro, 10.0).unwrap();
            voam(&mut mar);
            assert_eq!(mar.naus[1].vida, VIDA - 1, "giro {giro}");
        }
    }

    #[test]
    fn o_canhao_respeita_largada_recarga_e_numeros() {
        let mut mar = alinha(12.0);
        mar.k = LARGADA - 1;
        assert_eq!(mar.fogo(0, 0.0, 9.0), Err(Codigo::ForaDeHora));
        mar.k = LARGADA;
        assert_eq!(mar.fogo(0, f64::NAN, 9.0), Err(Codigo::MiraInvalida));
        assert_eq!(mar.fogo(0, 0.0, f64::INFINITY), Err(Codigo::MiraInvalida));
        mar.fogo(0, 0.0, 9.0).unwrap();
        assert_eq!(mar.fogo(0, 0.0, 9.0), Err(Codigo::ForaDeHora));
        mar.k += RECARGA;
        mar.fogo(0, 0.0, 900.0).unwrap();
        mar.naus[2].vida = 0;
        assert_eq!(mar.fogo(2, 0.0, 9.0), Err(Codigo::ForaDeHora));
    }

    #[test]
    fn mina_e_so_de_quem_afundou_e_fere_quem_passa() {
        let mut mar = alinha(12.0);
        assert_eq!(mar.mina(0, 5.0, 5.0), Err(Codigo::ForaDeHora));
        mar.naus[4].vida = 0;
        assert_eq!(mar.mina(4, 0.5, 0.5), Err(Codigo::CasaInvalida), "em cima de um barco");
        assert_eq!(mar.mina(4, 60.0, 0.0), Err(Codigo::CasaInvalida), "fora do mar calmo");
        assert_eq!(mar.mina(4, f64::NAN, 0.0), Err(Codigo::CasaInvalida));
        mar.mina(4, 6.0, 0.0).unwrap();
        assert_eq!(mar.mina(4, -6.0, 0.0), Err(Codigo::ForaDeHora), "uma de cada vez");
        (mar.naus[0].x, mar.naus[0].z) = (6.0, 0.0);
        mar.anda_minas();
        assert_eq!(mar.naus[0].vida, VIDA, "ainda não armou");
        mar.k += MINA_ARMA;
        mar.anda_minas();
        assert_eq!((mar.naus[0].vida, mar.minas.len()), (VIDA - 1, 0));
    }

    #[test]
    fn bala_estoura_mina() {
        let mut mar = alinha(18.0);
        mar.naus[4].vida = 0;
        mar.mina(4, 0.0, -9.0).unwrap();
        mar.fogo(0, 0.0, 9.0).unwrap();
        voam(&mut mar);
        assert!(mar.minas.is_empty());
        assert!(mar.saidas.iter().any(|s| matches!(s, Saida::MinaFim { estouro: true, .. })));
    }

    #[test]
    fn os_barcos_navegam_em_curva_dentro_do_mar_calmo() {
        let mut mar = Mar::novo(Sorte::com_semente(21));
        let (mut curvas, mut fora) = (0, 0);
        for _ in 0..20 * 90 {
            mar.tique();
            for n in &mar.naus {
                curvas += u32::from(n.guina.abs() > 0.1);
                let (cx, cz, r) = mar.olho();
                fora += u32::from((n.x - cx).hypot(n.z - cz) > r);
            }
        }
        assert!(curvas > 20 * 90, "quase não fazem curva: {curvas}");
        assert!(fora < 20 * 90 * 5 / 10, "saem demais: {fora}");
    }

    #[test]
    fn um_casco_nao_entra_no_outro() {
        let (mut juntos, mut total) = (0, 0);
        for semente in 0..20 {
            let mut mar = Mar::novo(Sorte::com_semente(semente));
            for _ in 0..20 * 90 {
                mar.tique();
                for i in 0..LUGARES {
                    for j in i + 1..LUGARES {
                        if mar.vivo(i) && mar.vivo(j) {
                            total += 1;
                            let toca = DISCOS.iter().any(|&p| {
                                let (x, z) = mar.naus[i].no_eixo(p);
                                mar.naus[j].encosta(x, z, 0.4)
                            });
                            juntos += u32::from(toca);
                        }
                    }
                }
            }
        }
        assert!(juntos * 200 < total, "cascos atravessados: {juntos} de {total}");
    }

    /// Números para acertar o ritmo: `cargo test ritmo -- --ignored --nocapture`.
    #[test]
    #[ignore = "só mede"]
    fn ritmo() {
        for nivel in [Nivel::Calmaria, Nivel::Ressaca, Nivel::Tormenta] {
            let (mut segundos, mut causas) = (Vec::new(), [0u32; 3]);
            let (mut tiros, mut acertos) = (0u32, 0u32);
            let mut primeiro = 0;
            for semente in 0..300 {
                let mar = ate_o_fim(semente, nivel);
                segundos.push(mar.k / 20);
                let mut k = 0;
                let mut viu = false;
                for s in &mar.saidas {
                    match s {
                        Saida::Mar(i) => k = i.k,
                        Saida::Impacto { causa, .. } => causas[*causa as usize] += 1,
                        Saida::Afundou { .. } if !viu => {
                            viu = true;
                            primeiro += k / 20;
                        }
                        _ => {}
                    }
                }
                for c in mar.podio() {
                    tiros += u32::from(c.tiros);
                    acertos += u32::from(c.acertos);
                }
            }
            segundos.sort_unstable();
            println!(
                "{nivel:?}: dura {} / {} / {} s; 1º a afundar {} s; pontaria {}%; bala, mina, raio {causas:?}",
                segundos[30],
                segundos[150],
                segundos[270],
                primeiro / 300,
                100 * acertos / tiros
            );
        }
    }
}
