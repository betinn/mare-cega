//! O tabuleiro, a frota e as formas das cartas. Nada aqui guarda estado de partida.

use serde::{Deserialize, Serialize};

use crate::sorte::Sorte;

pub const LADO: u8 = 10;
pub const CASAS: usize = 100;

pub fn linha(casa: u8) -> u8 {
    casa / LADO
}

pub fn coluna(casa: u8) -> u8 {
    casa % LADO
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Navio {
    Galeao,
    Fragata,
    Corveta,
    Escuna,
    Bote,
}

/// Do maior para o menor.
pub const FROTA: [Navio; 5] = [Navio::Galeao, Navio::Fragata, Navio::Corveta, Navio::Escuna, Navio::Bote];

impl Navio {
    pub fn tamanho(self) -> u8 {
        match self {
            Navio::Galeao => 5,
            Navio::Fragata => 4,
            Navio::Corveta | Navio::Escuna => 3,
            Navio::Bote => 2,
        }
    }
}

/// Onde um navio está. `casa` é a ponta de menor índice.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Posto {
    pub navio: Navio,
    pub casa: u8,
    pub horiz: bool,
}

impl Posto {
    pub fn casas(&self) -> Option<Vec<u8>> {
        segmento(self.casa, self.navio.tamanho(), self.horiz)
    }
}

/// `n` casas seguidas a partir de `casa`, ou nada se saírem do mar.
pub fn segmento(casa: u8, n: u8, horiz: bool) -> Option<Vec<u8>> {
    if casa as usize >= CASAS {
        return None;
    }
    let (inicio, passo) = if horiz { (coluna(casa), 1) } else { (linha(casa), LADO) };
    (inicio + n <= LADO).then(|| (0..n).map(|k| casa + k * passo).collect())
}

/// A casa e as até 8 em volta.
pub fn volta(casa: u8) -> Vec<u8> {
    let (l, c) = (linha(casa) as i8, coluna(casa) as i8);
    let mut casas = Vec::with_capacity(9);
    for dl in -1..=1 {
        for dc in -1..=1 {
            let (a, b) = (l + dl, c + dc);
            if (0..10).contains(&a) && (0..10).contains(&b) {
                casas.push((a * 10 + b) as u8);
            }
        }
    }
    casas
}

/// Os até 4 braços da cruz em volta da casa.
pub fn bracos(casa: u8) -> Vec<u8> {
    volta(casa).into_iter().filter(|&c| c != casa && (linha(c) == linha(casa) || coluna(c) == coluna(casa))).collect()
}

/// Frota completa, um navio de cada, dentro do mar e sem encostar, nem na diagonal.
pub fn frota_valida(frota: &[Posto]) -> bool {
    if frota.len() != FROTA.len() || !FROTA.iter().all(|n| frota.iter().any(|p| p.navio == *n)) {
        return false;
    }
    let mut proibida = [false; CASAS];
    for posto in frota {
        let Some(casas) = posto.casas() else { return false };
        if casas.iter().any(|&c| proibida[c as usize]) {
            return false;
        }
        for c in casas {
            for v in volta(c) {
                proibida[v as usize] = true;
            }
        }
    }
    true
}

pub fn sorteia_frota(sorte: &mut Sorte) -> Vec<Posto> {
    'de_novo: loop {
        let mut frota: Vec<Posto> = Vec::with_capacity(5);
        let mut proibida = [false; CASAS];
        for navio in FROTA {
            let mut vagas = Vec::new();
            for casa in 0..CASAS as u8 {
                for horiz in [true, false] {
                    let posto = Posto { navio, casa, horiz };
                    if posto.casas().is_some_and(|cs| cs.iter().all(|&c| !proibida[c as usize])) {
                        vagas.push(posto);
                    }
                }
            }
            let Some(posto) = sorte.escolhe(&vagas) else { continue 'de_novo };
            for c in posto.casas().unwrap_or_default() {
                for v in volta(c) {
                    proibida[v as usize] = true;
                }
            }
            frota.push(posto);
        }
        return frota;
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Carta {
    Salva,
    Linha,
    Arpao,
    Carga,
    Casco,
    Nevoa,
    Isca,
    Sonar,
    Farol,
    Gaivota,
    Tentaculo,
    Ressaca,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tipo {
    Ataque,
    Defesa,
    Informacao,
    Mare,
}

pub const CARTAS: [Carta; 12] = [
    Carta::Salva,
    Carta::Linha,
    Carta::Arpao,
    Carta::Carga,
    Carta::Casco,
    Carta::Nevoa,
    Carta::Isca,
    Carta::Sonar,
    Carta::Farol,
    Carta::Gaivota,
    Carta::Tentaculo,
    Carta::Ressaca,
];

impl Carta {
    pub fn tipo(self) -> Tipo {
        match self {
            Carta::Salva | Carta::Linha | Carta::Arpao | Carta::Carga => Tipo::Ataque,
            Carta::Casco | Carta::Nevoa | Carta::Isca => Tipo::Defesa,
            Carta::Sonar | Carta::Farol | Carta::Gaivota => Tipo::Informacao,
            Carta::Tentaculo | Carta::Ressaca => Tipo::Mare,
        }
    }
}

/// Três cartas, no máximo uma de cada tipo.
pub fn cartas_validas(cartas: &[Carta]) -> bool {
    cartas.len() == 3 && (0..3).all(|a| (a + 1..3).all(|b| cartas[a].tipo() != cartas[b].tipo()))
}

pub fn sorteia_cartas(sorte: &mut Sorte) -> Vec<Carta> {
    let mut tipos = [Tipo::Ataque, Tipo::Defesa, Tipo::Informacao, Tipo::Mare];
    sorte.embaralha(&mut tipos);
    tipos[..3]
        .iter()
        .filter_map(|t| {
            let do_tipo: Vec<Carta> = CARTAS.into_iter().filter(|c| c.tipo() == *t).collect();
            sorte.escolhe(&do_tipo)
        })
        .collect()
}
