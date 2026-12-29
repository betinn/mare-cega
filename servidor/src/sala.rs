//! Uma sala: dois lugares, a partida em curso e os relógios. Cada sala é uma tarefa própria.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use tokio::sync::{mpsc, oneshot};
use tokio::time::{Instant, sleep_until};

use crate::arena::Arena;
use crate::mare::Mare;
use crate::partida::{Lado, Partida};
use crate::protocolo::*;
use crate::regras::*;
use crate::sorte::Sorte;

pub const SALAS: usize = 200;
/// Salas da Tempestade: cada uma faz conta 20 vezes por segundo, e o servidor é pequeno.
pub const ARENAS: usize = 12;
const TURNO_MS: u32 = 60_000;
const PREPARO_MS: u32 = 300_000;
const QUEDA_BATALHA: Duration = Duration::from_secs(60);
const QUEDA: Duration = Duration::from_secs(300);
const OCIOSA: Duration = Duration::from_secs(1800);
/// Lugar da Maré.
const DELA: Lado = 1;

/// Fila de saída de uma conexão. Largar o `Sender` fecha a conexão.
pub type Fio = mpsc::Sender<String>;

pub enum Pedido {
    /// Sem ficha, pede um lugar vago. Com ficha, quer o lugar de volta.
    Senta {
        conexao: u64,
        fio: Fio,
        ficha: Option<String>,
        resposta: oneshot::Sender<Option<Lado>>,
    },
    Comando {
        lado: Lado,
        conexao: u64,
        entrada: Entrada,
    },
    Caiu {
        lado: Lado,
        conexao: u64,
    },
}

pub type Porta = mpsc::Sender<Pedido>;

/// Todas as salas abertas.
#[derive(Clone, Default)]
pub struct Porto(Arc<Mutex<HashMap<String, Berco>>>);

struct Berco {
    porta: Porta,
    arena: bool,
}

// Sem letra ou número que se confunda: 0 O, 1 I L.
const LETRAS: &[u8] = b"23456789ABCDEFGHJKMNPQRSTUVWXYZ";

impl Porto {
    pub fn abre(&self, modo: Modo, nivel: Option<Nivel>, canhao: bool) -> Result<Porta, Codigo> {
        let mut salas = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let arena = modo == Modo::Tempestade;
        if salas.len() >= SALAS || (arena && salas.values().filter(|b| b.arena).count() >= ARENAS) {
            return Err(Codigo::Lotado);
        }
        let mut sorte = Sorte::do_sistema();
        let codigo = loop {
            let c: String = (0..6).map(|_| LETRAS[sorte.ate(LETRAS.len())] as char).collect();
            if !salas.contains_key(&c) {
                break c;
            }
        };
        let (porta, pedidos) = mpsc::channel(32);
        salas.insert(codigo.clone(), Berco { porta: porta.clone(), arena });
        let vaga = Vaga { porto: self.clone(), codigo: codigo.clone() };
        tokio::spawn(async move {
            // Dentro da tarefa, para a vaga ser devolvida até se a sala quebrar.
            let _vaga = vaga;
            if arena {
                Arena::nova(codigo, nivel).roda(pedidos).await;
            } else {
                Sala::nova(codigo, modo, nivel, canhao).roda(pedidos).await;
            }
        });
        Ok(porta)
    }

    pub fn acha(&self, codigo: &str) -> Option<Porta> {
        let salas = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        salas.get(&codigo.to_ascii_uppercase()).map(|b| b.porta.clone())
    }

    pub fn abertas(&self) -> usize {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).len()
    }
}

/// O segredo que devolve o lugar a quem caiu.
pub fn nova_ficha() -> String {
    let mut sorte = Sorte::do_sistema();
    (0..32).map(|_| char::from(b"0123456789abcdef"[sorte.ate(16)])).collect()
}

struct Vaga {
    porto: Porto,
    codigo: String,
}

impl Drop for Vaga {
    fn drop(&mut self) {
        self.porto.0.lock().unwrap_or_else(PoisonError::into_inner).remove(&self.codigo);
    }
}

struct Assento {
    ficha: String,
    fio: Option<(u64, Fio)>,
    /// Caiu: perde o lugar nesta hora.
    volta_ate: Option<Instant>,
}

struct Sala {
    codigo: String,
    modo: Modo,
    nivel: Option<Nivel>,
    /// O tiro comum é de canhão.
    canhao: bool,
    fase: FaseSala,
    assentos: [Option<Assento>; 2],
    prontos: [Option<(Vec<Posto>, Vec<Carta>)>; 2],
    revanche: [bool; 2],
    fins: [Option<Saida>; 2],
    partida: Option<Partida>,
    mare: Option<Mare>,
    passo_em: Option<Instant>,
    turno_ate: Option<Instant>,
    preparo_ate: Option<Instant>,
    mare_em: Option<Instant>,
    ociosa_em: Instant,
    fechada: bool,
}

fn em(ms: u32) -> Instant {
    Instant::now() + Duration::from_millis(ms.into())
}

fn falta(ate: Option<Instant>) -> Option<u32> {
    ate.map(|t| t.saturating_duration_since(Instant::now()).as_millis() as u32)
}

impl Sala {
    fn nova(codigo: String, modo: Modo, nivel: Option<Nivel>, canhao: bool) -> Self {
        Self {
            codigo,
            modo,
            nivel,
            canhao,
            fase: FaseSala::Espera,
            assentos: [None, None],
            prontos: [None, None],
            revanche: [false; 2],
            fins: [None, None],
            partida: None,
            mare: None,
            passo_em: None,
            turno_ate: None,
            preparo_ate: None,
            mare_em: None,
            ociosa_em: Instant::now() + OCIOSA,
            fechada: false,
        }
    }

    async fn roda(mut self, mut pedidos: mpsc::Receiver<Pedido>) {
        while !self.fechada {
            let volta = |l: Lado| self.assentos[l].as_ref().and_then(|a| a.volta_ate);
            let alarme = [self.passo_em, self.turno_ate, self.preparo_ate, self.mare_em, volta(0), volta(1)]
                .into_iter()
                .flatten()
                .fold(self.ociosa_em, Instant::min);
            tokio::select! {
                pedido = pedidos.recv() => match pedido {
                    Some(p) => self.atende(p),
                    None => return,
                },
                () = sleep_until(alarme) => self.toca(Instant::now()),
            }
        }
    }

    // ── Pedidos ─────────────────────────────────────────────────────

    fn atende(&mut self, pedido: Pedido) {
        match pedido {
            Pedido::Senta { conexao, fio, ficha, resposta } => {
                let lado = match ficha {
                    None => self.senta(conexao, fio),
                    Some(ficha) => self.volta(conexao, fio, &ficha),
                };
                let _ = resposta.send(lado);
            }
            Pedido::Comando { lado, conexao, entrada } => {
                // Uma conexão já substituída não manda mais nada.
                if self.e_dele(lado, conexao) {
                    self.ociosa_em = Instant::now() + OCIOSA;
                    if let Err(codigo) = self.obedece(lado, entrada) {
                        self.manda(lado, codigo.into());
                    }
                }
            }
            Pedido::Caiu { lado, conexao } => {
                if self.e_dele(lado, conexao) {
                    self.solta(lado);
                }
            }
        }
    }

    fn e_dele(&self, lado: Lado, conexao: u64) -> bool {
        self.assentos[lado].as_ref().and_then(|a| a.fio.as_ref()).is_some_and(|(c, _)| *c == conexao)
    }

    fn senta(&mut self, conexao: u64, fio: Fio) -> Option<Lado> {
        if self.fase != FaseSala::Espera {
            return None;
        }
        let lado = self.assentos.iter().position(Option::is_none)?;
        self.assentos[lado] = Some(Assento { ficha: nova_ficha(), fio: Some((conexao, fio)), volta_ate: None });
        self.apresenta(lado);
        if self.modo == Modo::Mare || lado == 1 {
            self.prepara();
        } else {
            self.manda_rival(lado);
        }
        Some(lado)
    }

    fn volta(&mut self, conexao: u64, fio: Fio, ficha: &str) -> Option<Lado> {
        let lado = self.assentos.iter().position(|a| a.as_ref().is_some_and(|a| a.ficha == ficha))?;
        self.manda(lado, Saida::Encerrada { motivo: MotivoEncerrada::OutraConexao });
        let assento = self.assentos[lado].as_mut()?;
        assento.fio = Some((conexao, fio));
        assento.volta_ate = None;
        self.apresenta(lado);
        self.manda_retrato(lado);
        self.manda_rival(lado);
        match self.fase {
            FaseSala::Preparo if self.prontos[lado].is_none() => {
                self.manda(lado, Saida::Preparo { prazo_ms: falta(self.preparo_ate) });
            }
            FaseSala::Fim => {
                if let Some(fim) = self.fins[lado].clone() {
                    self.manda(lado, fim);
                }
            }
            _ => {}
        }
        self.manda_rival(1 - lado);
        Some(lado)
    }

    /// A conexão do lado caiu: guarda o lugar por um tempo.
    fn solta(&mut self, lado: Lado) {
        let na_batalha = self.fase == FaseSala::Batalha && self.modo == Modo::Duelo;
        if let Some(assento) = &mut self.assentos[lado] {
            assento.fio = None;
            assento.volta_ate = Some(Instant::now() + if na_batalha { QUEDA_BATALHA } else { QUEDA });
        }
        self.manda_rival(1 - lado);
    }

    fn obedece(&mut self, lado: Lado, entrada: Entrada) -> Result<(), Codigo> {
        match entrada {
            Entrada::Pronto { frota, cartas } => return self.pronto(lado, frota, cartas),
            Entrada::Revanche {} => return self.pede_revanche(lado),
            Entrada::Sair {} => {
                self.abandona(lado);
                return Ok(());
            }
            _ => {}
        }
        let partida = (self.partida.as_mut()).filter(|p| !p.acabou()).ok_or(Codigo::ForaDeHora)?;
        match entrada {
            // Defender não mexe no relógio do voo.
            Entrada::Defender { tiro } => return partida.defende(lado, tiro),
            Entrada::Atirar { casa } => partida.atira(lado, casa)?,
            Entrada::Disparar { giro, forca } => partida.dispara(lado, giro, forca)?,
            Entrada::Carta(jogada) => partida.joga(lado, &jogada)?,
            Entrada::Desistir {} => partida.entrega(lado, MotivoFim::Desistencia),
            _ => return Err(Codigo::ForaDeHora),
        }
        self.andou();
        Ok(())
    }

    // ── Relógios ────────────────────────────────────────────────────

    fn toca(&mut self, agora: Instant) {
        let venceu = |t: Option<Instant>| t.is_some_and(|t| t <= agora);
        if venceu(self.passo_em) {
            self.passo_em = None;
            if let Some(p) = &mut self.partida {
                p.avanca();
            }
            self.andou();
        }
        if venceu(self.turno_ate) {
            self.turno_ate = None;
            if let Some(p) = &mut self.partida {
                p.estoura();
            }
            self.andou();
        }
        if venceu(self.mare_em) {
            self.mare_em = None;
            self.vez_da_mare();
        }
        for lado in 0..2 {
            if venceu(self.assentos[lado].as_ref().and_then(|a| a.volta_ate)) {
                return self.abandona(lado);
            }
        }
        if venceu(self.preparo_ate) || self.ociosa_em <= agora {
            self.encerra(MotivoEncerrada::Tempo);
        }
    }

    // ── Preparo ─────────────────────────────────────────────────────

    fn prepara(&mut self) {
        self.fase = FaseSala::Preparo;
        self.partida = None;
        self.prontos = [None, None];
        self.revanche = [false; 2];
        self.fins = [None, None];
        if self.modo == Modo::Mare {
            let mut mare = Mare::nova(self.nivel.unwrap_or(Nivel::Ressaca), Sorte::do_sistema());
            self.prontos[DELA] = Some(mare.prepara());
            self.mare = Some(mare);
        } else {
            self.preparo_ate = Some(em(PREPARO_MS));
        }
        for lado in 0..2 {
            self.manda_rival(lado);
            self.manda(lado, Saida::Preparo { prazo_ms: falta(self.preparo_ate) });
        }
    }

    fn pronto(&mut self, lado: Lado, frota: Vec<Posto>, cartas: Vec<Carta>) -> Result<(), Codigo> {
        if self.fase != FaseSala::Preparo || self.prontos[lado].is_some() {
            return Err(Codigo::ForaDeHora);
        }
        if !frota_valida(&frota) {
            return Err(Codigo::FrotaInvalida);
        }
        if !cartas_validas(&cartas) {
            return Err(Codigo::CartasInvalidas);
        }
        self.prontos[lado] = Some((frota, cartas));
        self.manda(lado, Saida::Pronto {});
        self.manda_rival(1 - lado);
        if let [Some(a), Some(b)] = &self.prontos {
            let mut sorte = Sorte::do_sistema();
            let duelo = self.modo == Modo::Duelo;
            // Contra a Maré, quem começa é o jogador.
            let comeca = if duelo { sorte.ate(2) } else { 1 - DELA };
            let partida = Partida::nova([a.clone(), b.clone()], comeca, duelo.then_some(TURNO_MS), sorte);
            // No duelo não há nível: o vento é o do meio.
            let vento = self.nivel.unwrap_or(Nivel::Ressaca);
            self.partida = Some(if self.canhao { partida.com_canhao(vento) } else { partida });
            self.fase = FaseSala::Batalha;
            self.preparo_ate = None;
            for lado in 0..2 {
                self.manda_retrato(lado);
            }
            if let Some(p) = &mut self.partida {
                p.comeca();
            }
            self.andou();
        }
        Ok(())
    }

    fn pede_revanche(&mut self, lado: Lado) -> Result<(), Codigo> {
        if self.fase != FaseSala::Fim {
            return Err(Codigo::ForaDeHora);
        }
        self.revanche[lado] = true;
        self.manda(lado, Saida::Revanche { quem: Quem::Voce });
        self.manda(1 - lado, Saida::Revanche { quem: Quem::Rival });
        if self.modo == Modo::Mare || self.revanche == [true; 2] {
            self.prepara();
        }
        Ok(())
    }

    // ── Batalha ─────────────────────────────────────────────────────

    /// A partida mudou: entrega as mensagens e acerta os relógios.
    fn andou(&mut self) {
        let Some(partida) = &mut self.partida else { return };
        let saidas = std::mem::take(&mut partida.saidas);
        self.passo_em = partida.espera().map(em);
        self.turno_ate = None;
        self.mare_em = None;
        if partida.acabou() {
            self.fase = FaseSala::Fim;
        }
        for (lado, saida) in saidas {
            match (&saida, self.modo) {
                (Saida::Vez(Vez { prazo_ms: Some(ms), .. }), _) => self.turno_ate = Some(em(*ms)),
                // A Maré pensa um pouco antes de jogar.
                (Saida::Vez(Vez { quem: Quem::Voce, .. }), Modo::Mare) if lado == DELA => {
                    self.mare_em = Some(em(900 + Sorte::do_sistema().ate(900) as u32));
                }
                (Saida::Voo { quem: Quem::Rival, tiro, casa: Some(casa), .. }, Modo::Mare) if lado == DELA => {
                    let quer = self.mare.as_mut().is_some_and(|m| m.defende(*casa));
                    if let (true, Some(p)) = (quer, self.partida.as_mut()) {
                        let _ = p.defende(DELA, *tiro);
                    }
                }
                (Saida::Fim { .. }, _) => self.fins[lado] = Some(saida.clone()),
                _ => {}
            }
            self.manda(lado, saida);
        }
    }

    fn vez_da_mare(&mut self) {
        let (Some(mare), Some(partida)) = (&mut self.mare, &mut self.partida) else { return };
        let feito = match mare.joga() {
            Entrada::Atirar { casa } => partida.atira(DELA, casa),
            Entrada::Disparar { giro, forca } => partida.dispara(DELA, giro, forca),
            Entrada::Carta(jogada) => partida.joga(DELA, &jogada),
            _ => Err(Codigo::ForaDeHora),
        };
        if feito.is_err() {
            // Jogada recusada não pode parar a partida: atira na primeira casa que valer.
            partida.atira_onde_der(DELA);
        }
        self.andou();
    }

    // ── Saída ───────────────────────────────────────────────────────

    /// O lado foi embora de vez.
    fn abandona(&mut self, lado: Lado) {
        self.assentos[lado] = None;
        if let Some(p) = self.partida.as_mut().filter(|p| !p.acabou()) {
            p.entrega(lado, MotivoFim::Abandono);
            self.andou();
        }
        self.manda(1 - lado, Saida::Rival { estado: EstadoRival::Saiu, pronto: false, prazo_ms: None });
        self.encerra(MotivoEncerrada::Saiu);
    }

    fn encerra(&mut self, motivo: MotivoEncerrada) {
        for lado in 0..2 {
            self.manda(lado, Saida::Encerrada { motivo });
        }
        self.fechada = true;
    }

    // ── Mensagens ───────────────────────────────────────────────────

    fn apresenta(&mut self, lado: Lado) {
        if let Some(assento) = &self.assentos[lado] {
            let ficha = assento.ficha.clone();
            let (codigo, canhao) = (self.codigo.clone(), self.canhao);
            let sala = Saida::Sala { codigo, ficha, modo: self.modo, nivel: self.nivel, canhao };
            self.manda(lado, sala);
        }
    }

    /// Conta ao lado como está o rival dele.
    fn manda_rival(&mut self, lado: Lado) {
        let outro = 1 - lado;
        let (estado, prazo_ms) = match &self.assentos[outro] {
            _ if self.modo == Modo::Mare => (EstadoRival::Presente, None),
            None => (EstadoRival::Esperando, None),
            Some(a) if a.fio.is_some() => (EstadoRival::Presente, None),
            Some(a) => (EstadoRival::Ausente, falta(a.volta_ate)),
        };
        self.manda(lado, Saida::Rival { estado, pronto: self.prontos[outro].is_some(), prazo_ms });
    }

    fn manda_retrato(&mut self, lado: Lado) {
        let outro = 1 - lado;
        let presente = self.modo == Modo::Mare || self.assentos[outro].as_ref().is_some_and(|a| a.fio.is_some());
        let mut batalha = (self.partida.as_ref()).filter(|p| !p.acabou()).map(|p| Box::new(p.retrato(lado)));
        // Quem volta no meio do turno recebe o tempo que resta, não o inteiro.
        if let Some(vez) = batalha.as_mut().and_then(|b| b.vez.as_mut()) {
            vez.prazo_ms = falta(self.turno_ate).or(vez.prazo_ms);
        }
        let estado = Saida::Estado {
            fase: self.fase,
            pronto: self.prontos[lado].is_some(),
            rival_presente: presente,
            rival_pronto: self.prontos[outro].is_some(),
            batalha,
        };
        self.manda(lado, estado);
    }

    fn manda(&mut self, lado: Lado, saida: Saida) {
        if self.modo == Modo::Mare && lado == DELA {
            if let Some(mare) = &mut self.mare {
                mare.recebe(&saida);
            }
            return;
        }
        let Some((_, fio)) = self.assentos[lado].as_ref().and_then(|a| a.fio.as_ref()) else { return };
        let Ok(texto) = serde_json::to_string(&saida) else { return };
        if fio.try_send(texto).is_err() {
            // Fila cheia ou conexão morta: larga o fio. A pessoa pode voltar com a ficha.
            self.solta(lado);
        }
    }
}
