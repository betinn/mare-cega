//! A Maré, a adversária do jogo. Só sabe o que as mensagens dela contam.

use crate::protocolo::{Entrada, Nivel, Saida};
use crate::regras::{Carta, Posto, sorteia_cartas, sorteia_frota};
use crate::sorte::Sorte;

pub struct Mare {
    #[allow(dead_code)]
    nivel: Nivel,
    sorte: Sorte,
    livres: Vec<u8>,
}

impl Mare {
    pub fn nova(nivel: Nivel, sorte: Sorte) -> Self {
        Self { nivel, sorte, livres: (0..100).collect() }
    }

    /// Esconde a frota e escolhe as cartas.
    pub fn prepara(&mut self) -> (Vec<Posto>, Vec<Carta>) {
        (sorteia_frota(&mut self.sorte), sorteia_cartas(&mut self.sorte))
    }

    /// Tudo o que a Maré fica sabendo passa por aqui, já filtrado para ela.
    pub fn recebe(&mut self, _saida: &Saida) {}

    /// A próxima jogada: `Atirar` ou `Carta`.
    pub fn joga(&mut self) -> Entrada {
        let k = self.sorte.ate(self.livres.len());
        Entrada::Atirar { casa: self.livres.swap_remove(k) }
    }

    /// Há uma bala no ar contra a Maré: usa o Casco reforçado?
    pub fn defende(&mut self, _casa: u8) -> bool {
        false
    }
}
