//! Limites por conexão e por endereço.

use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

pub const MENSAGENS_POR_SEGUNDO: f64 = 10.0;
pub const FOLGA: f64 = 20.0;
pub const CONEXOES: usize = 400;
pub const CONEXOES_POR_ENDERECO: usize = 12;
pub const TENTATIVAS_POR_MINUTO: u32 = 20;

/// Balde de fichas: enche devagar, cada mensagem tira uma.
pub struct Balde {
    fichas: f64,
    visto: Instant,
}

impl Balde {
    pub fn novo(agora: Instant) -> Self {
        Self { fichas: FOLGA, visto: agora }
    }

    pub fn tira(&mut self, agora: Instant) -> bool {
        let passou = agora.saturating_duration_since(self.visto).as_secs_f64();
        self.visto = agora;
        self.fichas = (self.fichas + passou * MENSAGENS_POR_SEGUNDO).min(FOLGA);
        if self.fichas < 1.0 {
            return false;
        }
        self.fichas -= 1.0;
        true
    }
}

struct Uso {
    conexoes: usize,
    tentativas: u32,
    desde: Instant,
}

#[derive(Default)]
struct Mapa {
    total: usize,
    usos: HashMap<IpAddr, Uso>,
}

#[derive(Clone, Default)]
pub struct Porteiro(Arc<Mutex<Mapa>>);

/// Vale enquanto a conexão existe.
pub struct Passe {
    porteiro: Porteiro,
    ip: IpAddr,
}

const JANELA: Duration = Duration::from_secs(60);

impl Porteiro {
    pub fn entra(&self, ip: IpAddr) -> Option<Passe> {
        let ip = rede_de(ip);
        let mut mapa = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let agora = Instant::now();
        mapa.usos.retain(|_, u| u.conexoes > 0 || agora.duration_since(u.desde) < JANELA);
        if mapa.total >= CONEXOES {
            return None;
        }
        let uso = mapa.usos.entry(ip).or_insert(Uso { conexoes: 0, tentativas: 0, desde: agora });
        if uso.conexoes >= CONEXOES_POR_ENDERECO {
            return None;
        }
        uso.conexoes += 1;
        mapa.total += 1;
        Some(Passe { porteiro: self.clone(), ip })
    }
}

impl Passe {
    /// Conta uma criação de sala ou tentativa de código.
    pub fn tenta(&self) -> bool {
        let mut mapa = self.porteiro.0.lock().unwrap_or_else(PoisonError::into_inner);
        let Some(uso) = mapa.usos.get_mut(&self.ip) else { return false };
        let agora = Instant::now();
        if agora.duration_since(uso.desde) >= JANELA {
            uso.desde = agora;
            uso.tentativas = 0;
        }
        uso.tentativas += 1;
        uso.tentativas <= TENTATIVAS_POR_MINUTO
    }
}

impl Drop for Passe {
    fn drop(&mut self) {
        let mut mapa = self.porteiro.0.lock().unwrap_or_else(PoisonError::into_inner);
        mapa.total = mapa.total.saturating_sub(1);
        if let Some(uso) = mapa.usos.get_mut(&self.ip) {
            uso.conexoes = uso.conexoes.saturating_sub(1);
        }
    }
}

/// No IPv6 uma pessoa tem uma rede /64 inteira: conta a rede, não o endereço.
fn rede_de(ip: IpAddr) -> IpAddr {
    match ip.to_canonical() {
        IpAddr::V6(v6) => IpAddr::V6((u128::from(v6) >> 64 << 64).into()),
        v4 => v4,
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn balde_aguenta_a_folga_e_enche_de_novo() {
        let t0 = Instant::now();
        let mut balde = Balde::novo(t0);
        assert!((0..20).all(|_| balde.tira(t0)));
        assert!(!balde.tira(t0));
        assert!(balde.tira(t0 + Duration::from_millis(150)));
        assert!(!balde.tira(t0 + Duration::from_millis(150)));
    }

    #[test]
    fn porteiro_limita_por_endereco_e_devolve_o_lugar() {
        let porteiro = Porteiro::default();
        let ip: IpAddr = "2001:db8::1".parse().unwrap();
        let vizinho: IpAddr = "2001:db8::2".parse().unwrap();
        let mut passes: Vec<_> = (0..CONEXOES_POR_ENDERECO).map(|_| porteiro.entra(ip).unwrap()).collect();
        assert!(porteiro.entra(vizinho).is_none(), "mesma rede /64");
        assert!(porteiro.entra("192.0.2.1".parse().unwrap()).is_some());
        assert!((0..TENTATIVAS_POR_MINUTO).all(|_| passes[0].tenta()));
        assert!(!passes[1].tenta());
        passes.pop();
        assert!(porteiro.entra(ip).is_some());
    }
}
