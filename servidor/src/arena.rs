//! A sala da Tempestade: até 5 lugares, bots nos vagos e o relógio que faz o mar andar.
//! Fala com a rede pelos mesmos pedidos da sala de turnos (`sala.rs`).

use std::time::Duration;

use tokio::sync::mpsc;
use tokio::time::{Instant, MissedTickBehavior, interval, sleep_until};

use crate::protocolo::*;
use crate::sala::{Fio, Pedido, nova_ficha};
use crate::sorte::Sorte;
use crate::tempestade::{LUGARES, Mar, TIQUE_MS};

/// Quanto o lugar de quem caiu fica guardado. Enquanto isso um bot atira por ele.
const QUEDA: Duration = Duration::from_secs(90);
const QUEDA_ESPERA: Duration = Duration::from_secs(45);
/// Sala parada, sem partida.
const OCIOSA: Duration = Duration::from_secs(600);
/// Alguém pediu outra partida: os demais têm este tempo para olhar o resultado.
const OUTRA: Duration = Duration::from_secs(10);
const NOME: usize = 12;
const BOTS: [&str; LUGARES] = ["Tainha", "Garoupa", "Badejo", "Marlim", "Sardinha"];

struct Assento {
    ficha: String,
    nome: String,
    fio: Option<(u64, Fio)>,
    /// Caiu: perde o lugar nesta hora.
    volta_ate: Option<Instant>,
    pronto: bool,
}

pub struct Arena {
    codigo: String,
    /// Só na partida de uma pessoa contra bots.
    nivel: Option<Nivel>,
    fase: FaseSala,
    assentos: [Option<Assento>; LUGARES],
    mar: Option<Mar>,
    outra_em: Option<Instant>,
    ociosa_em: Instant,
    fechada: bool,
}

/// Letras, números e espaço, até 12. O resto some.
fn limpa_nome(bruto: &str) -> String {
    let limpo: String = bruto.chars().filter(|c| c.is_alphanumeric() || *c == ' ').collect();
    limpo.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(NOME).collect::<String>().trim_end().to_owned()
}

impl Arena {
    pub fn nova(codigo: String, nivel: Option<Nivel>) -> Self {
        Self {
            codigo,
            nivel,
            fase: FaseSala::Espera,
            assentos: std::array::from_fn(|_| None),
            mar: None,
            outra_em: None,
            ociosa_em: Instant::now() + OCIOSA,
            fechada: false,
        }
    }

    pub async fn roda(mut self, mut pedidos: mpsc::Receiver<Pedido>) {
        let mut relogio = interval(Duration::from_millis(TIQUE_MS));
        // Atrasou: segue do ponto em que está, sem correr atrás.
        relogio.set_missed_tick_behavior(MissedTickBehavior::Skip);
        while !self.fechada {
            let em_batalha = self.fase == FaseSala::Batalha;
            let ociosa = (!em_batalha).then_some(self.ociosa_em);
            let voltas = self.assentos.iter().flatten().filter_map(|a| a.volta_ate);
            let alarme = voltas.chain(self.outra_em).chain(ociosa).min();
            tokio::select! {
                pedido = pedidos.recv() => match pedido {
                    Some(p) => self.atende(p),
                    None => return,
                },
                _ = relogio.tick(), if em_batalha => self.tique(),
                () = sleep_until(alarme.unwrap_or_else(Instant::now)), if alarme.is_some() => self.toca(Instant::now()),
            }
        }
    }

    // ── Pedidos ─────────────────────────────────────────────────────

    fn atende(&mut self, pedido: Pedido) {
        match pedido {
            Pedido::Senta { conexao, fio, ficha, resposta } => {
                let lugar = match ficha {
                    None => self.senta(conexao, fio),
                    Some(ficha) => self.volta(conexao, fio, &ficha),
                };
                let _ = resposta.send(lugar);
            }
            Pedido::Comando { lado, conexao, entrada } => {
                if self.e_dele(lado, conexao) {
                    self.ociosa_em = Instant::now() + OCIOSA;
                    if let Err(codigo) = self.obedece(lado, entrada) {
                        self.manda(lado, &codigo.into());
                    }
                }
            }
            Pedido::Caiu { lado, conexao } => {
                if self.e_dele(lado, conexao) {
                    self.solta(lado);
                    self.saguao();
                    self.confere_outra();
                }
            }
        }
    }

    fn e_dele(&self, i: usize, conexao: u64) -> bool {
        self.assentos[i].as_ref().and_then(|a| a.fio.as_ref()).is_some_and(|(c, _)| *c == conexao)
    }

    /// Quem chega com a partida andando assume o barco de um bot, de preferência um que ainda navega.
    fn senta(&mut self, conexao: u64, fio: Fio) -> Option<usize> {
        let navega = |i: &usize| self.mar.as_ref().is_none_or(|m| m.vivo(*i));
        let vagos = || (0..LUGARES).filter(|&i| self.assentos[i].is_none());
        let i = vagos().find(navega).or_else(|| vagos().next())?;
        let primeiro = self.assentos.iter().all(Option::is_none);
        self.assentos[i] = Some(Assento {
            ficha: nova_ficha(),
            nome: format!("Capitão {}", i + 1),
            fio: Some((conexao, fio)),
            volta_ate: None,
            pronto: false,
        });
        self.apresenta(i);
        // Contra bots não há quem esperar.
        if primeiro && self.nivel.is_some() && self.fase == FaseSala::Espera {
            self.larga();
        } else {
            self.saguao();
            self.retrata(i);
        }
        Some(i)
    }

    fn volta(&mut self, conexao: u64, fio: Fio, ficha: &str) -> Option<usize> {
        let i = self.assentos.iter().position(|a| a.as_ref().is_some_and(|a| a.ficha == ficha))?;
        self.manda(i, &Saida::Encerrada { motivo: MotivoEncerrada::OutraConexao });
        let assento = self.assentos[i].as_mut()?;
        assento.fio = Some((conexao, fio));
        assento.volta_ate = None;
        self.apresenta(i);
        self.saguao();
        self.retrata(i);
        Some(i)
    }

    /// O mar como está agora, para quem chegou no meio ou voltou.
    fn retrata(&mut self, i: usize) {
        let Some(mar) = &self.mar else { return };
        let retrato = mar.retrato(i);
        let podio = mar.acabou().then(|| Saida::Podio { ordem: mar.podio() });
        self.manda(i, &retrato);
        if let Some(podio) = podio {
            self.manda(i, &podio);
        }
    }

    fn solta(&mut self, i: usize) {
        let quanto = if self.fase == FaseSala::Espera { QUEDA_ESPERA } else { QUEDA };
        if let Some(a) = &mut self.assentos[i] {
            a.fio = None;
            a.pronto = false;
            a.volta_ate = Some(Instant::now() + quanto);
        }
    }

    fn obedece(&mut self, i: usize, entrada: Entrada) -> Result<(), Codigo> {
        let mar = self.mar.as_mut().ok_or(Codigo::ForaDeHora);
        match entrada {
            Entrada::Fogo { giro, alcance } => mar?.fogo(i, giro.into(), alcance.into())?,
            Entrada::Mina { x, z } => mar?.mina(i, x.into(), z.into())?,
            Entrada::Comecar {} => return self.comeca(i),
            Entrada::Nome { nome } => {
                let nome = limpa_nome(&nome);
                if let Some(a) = &mut self.assentos[i] {
                    a.nome = if nome.is_empty() { format!("Capitão {}", i + 1) } else { nome };
                }
                self.saguao();
            }
            Entrada::Sair {} => self.levanta(i),
            _ => return Err(Codigo::ForaDeHora),
        }
        self.entrega();
        Ok(())
    }

    fn comeca(&mut self, i: usize) -> Result<(), Codigo> {
        match self.fase {
            FaseSala::Espera => {
                self.larga();
                return Ok(());
            }
            // Com alguém ainda no mar, a partida é dele: quem afundou espera.
            FaseSala::Batalha if self.alguem_navega() => return Err(Codigo::ForaDeHora),
            _ => {}
        }
        if let Some(a) = &mut self.assentos[i] {
            a.pronto = true;
        }
        self.outra_em.get_or_insert(Instant::now() + OUTRA);
        self.confere_outra();
        Ok(())
    }

    fn alguem_navega(&self) -> bool {
        let Some(mar) = &self.mar else { return false };
        let presente = |a: &Option<Assento>| a.as_ref().is_some_and(|a| a.fio.is_some());
        !mar.acabou() && self.assentos.iter().enumerate().any(|(i, a)| presente(a) && mar.vivo(i))
    }

    /// Todos os presentes pediram outra: começa já.
    fn confere_outra(&mut self) {
        if self.outra_em.is_none() {
            return;
        }
        let mut presentes = self.assentos.iter().flatten().filter(|a| a.fio.is_some()).peekable();
        if presentes.peek().is_some() && presentes.all(|a| a.pronto) {
            self.larga();
        } else {
            self.saguao();
        }
    }

    // ── Relógios ────────────────────────────────────────────────────

    fn toca(&mut self, agora: Instant) {
        for i in 0..LUGARES {
            if self.assentos[i].as_ref().and_then(|a| a.volta_ate).is_some_and(|t| t <= agora) {
                self.levanta(i);
            }
        }
        if self.fechada {
            return;
        }
        if self.outra_em.is_some_and(|t| t <= agora) {
            // Quem chegou ao mar com esta pessoa ainda navegando não perde a partida.
            if self.alguem_navega() {
                self.outra_em = None;
            } else {
                self.larga();
            }
        }
        if self.fase != FaseSala::Batalha && self.ociosa_em <= agora {
            for i in 0..LUGARES {
                self.manda(i, &Saida::Encerrada { motivo: MotivoEncerrada::Tempo });
            }
            self.fechada = true;
        }
    }

    /// Partida nova, com quem está na sala e bots no resto.
    fn larga(&mut self) {
        self.mar = Some(Mar::novo(Sorte::do_sistema()));
        self.fase = FaseSala::Batalha;
        self.outra_em = None;
        for a in self.assentos.iter_mut().flatten() {
            a.pronto = false;
        }
        self.saguao();
        for i in 0..LUGARES {
            self.retrata(i);
        }
    }

    fn tique(&mut self) {
        let Some(mar) = &mut self.mar else { return };
        mar.tique();
        for (i, a) in self.assentos.iter().enumerate() {
            if a.as_ref().is_none_or(|a| a.fio.is_none()) {
                mar.bot(i, self.nivel.unwrap_or(Nivel::Ressaca));
            }
        }
        self.entrega();
    }

    /// Manda a todos o que aconteceu no mar.
    fn entrega(&mut self) {
        let Some(mar) = &mut self.mar else { return };
        let saidas = std::mem::take(&mut mar.saidas);
        if mar.acabou() && self.fase == FaseSala::Batalha {
            self.fase = FaseSala::Fim;
            self.ociosa_em = Instant::now() + OCIOSA;
        }
        for saida in &saidas {
            self.manda_todos(saida);
        }
    }

    /// Foi embora de vez: o lugar volta a ser de bot. Sem ninguém, a sala acaba.
    fn levanta(&mut self, i: usize) {
        self.assentos[i] = None;
        if self.assentos.iter().all(Option::is_none) {
            self.fechada = true;
            return;
        }
        self.saguao();
        self.confere_outra();
    }

    // ── Mensagens ───────────────────────────────────────────────────

    fn apresenta(&mut self, i: usize) {
        if let Some(a) = &self.assentos[i] {
            let (codigo, ficha) = (self.codigo.clone(), a.ficha.clone());
            self.manda(i, &Saida::Sala { codigo, ficha, modo: Modo::Tempestade, nivel: self.nivel, canhao: false });
        }
    }

    /// Quem está em cada lugar, para todos.
    fn saguao(&mut self) {
        let lugares: Vec<Lugar> = (self.assentos.iter().enumerate())
            .map(|(i, a)| match a {
                Some(a) => Lugar { nome: a.nome.clone(), bot: false, presente: a.fio.is_some(), pronto: a.pronto },
                None => Lugar { nome: BOTS[i].to_owned(), bot: true, presente: true, pronto: false },
            })
            .collect();
        let prazo_ms = self.outra_em.map(|t| t.saturating_duration_since(Instant::now()).as_millis() as u32);
        for i in 0..LUGARES {
            self.manda(i, &Saida::Saguao { fase: self.fase, eu: i as u8, lugares: lugares.clone(), prazo_ms });
        }
    }

    fn manda(&mut self, i: usize, saida: &Saida) {
        if self.assentos[i].as_ref().is_some_and(|a| a.fio.is_some())
            && let Ok(texto) = serde_json::to_string(saida)
        {
            self.envia(i, texto);
        }
    }

    fn manda_todos(&mut self, saida: &Saida) {
        let Ok(texto) = serde_json::to_string(saida) else { return };
        for i in 0..LUGARES {
            self.envia(i, texto.clone());
        }
    }

    fn envia(&mut self, i: usize, texto: String) {
        let Some((_, fio)) = self.assentos[i].as_ref().and_then(|a| a.fio.as_ref()) else { return };
        if fio.try_send(texto).is_err() {
            // Fila cheia ou conexão morta: larga o fio. A pessoa pode voltar com a ficha.
            self.solta(i);
        }
    }
}

#[cfg(test)]
mod testes {
    use super::limpa_nome;

    #[test]
    fn nome_fica_curto_e_limpo() {
        assert_eq!(limpa_nome("  Zé   da Ilha "), "Zé da Ilha");
        assert_eq!(limpa_nome("<b>oi</b>\u{202e}\n"), "boib");
        assert_eq!(limpa_nome("abcdefghijk lmnop"), "abcdefghijk");
        assert_eq!(limpa_nome("♥♥♥"), "");
    }
}
