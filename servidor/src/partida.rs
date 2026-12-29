//! Uma batalha, do primeiro tiro ao último casco. É a única dona da verdade.
//!
//! Sem relógio e sem rede: quem chama entrega comandos, espera o tempo de [`Partida::espera`]
//! e chama [`Partida::avanca`]. As mensagens saem de [`Partida::saidas`], cada uma já na versão
//! do lado que vai recebê-la. Nada do que um lado não pode saber entra na mensagem dele.

use std::collections::VecDeque;

use crate::canhao::{Ares, GIRO_MAX};
use crate::protocolo::*;
use crate::regras::*;
use crate::sorte::Sorte;

/// Lado da mesa: 0 ou 1.
pub type Lado = usize;

pub const VOO_MS: u32 = 1700;
pub const VOO_RAJADA_MS: u32 = 1200;
/// Folga da rede para o `defender` chegar.
pub const TOLERANCIA_MS: u32 = 150;
pub const TIRO_MS: u32 = 1000;
pub const ACERTO_MS: u32 = 1200;
pub const FUNDO_MS: u32 = 3000;
pub const CARTA_MS: u32 = 1100;
pub const EFEITO_MS: u32 = 1300;
pub const ISCA_MS: u32 = 900;
pub const NEVOA_MS: u32 = 900;
pub const NEVOA_TIRO_MS: u32 = 500;
pub const NEVOA_FUNDO_MS: u32 = 1500;
/// Turnos seguidos sem jogar que perdem a batalha.
pub const ESTOUROS: u8 = 3;

/// O que aconteceu de verdade numa casa atirada.
#[derive(Clone, Copy, PartialEq)]
enum Tiro {
    Agua,
    Casco(usize),
    Isca,
}

struct Isca {
    casa: u8,
    mordida: bool,
    revelada: bool,
    resta: u8,
}

/// Tudo de um jogador: o mar dele, as cartas dele e o que o rival já sabe desse mar.
struct Jogador {
    frota: Vec<Posto>,
    /// Navio em cada casa, pelo índice na frota.
    navios: [Option<usize>; CASAS],
    /// Tiros que caíram neste mar: a verdade.
    tiros: [Option<Tiro>; CASAS],
    /// Este mar como o rival o vê.
    visto: [Option<Marca>; CASAS],
    /// Navios que o rival já sabe que afundaram.
    anunciados: Vec<usize>,
    /// Tiros e leituras do rival presos na névoa deste mar.
    presos: Vec<u8>,
    leituras: Vec<Leitura>,
    nevoa: u8,
    isca: Option<Isca>,
    cartas: Vec<CartaSua>,
    /// Turnos que as cartas deste jogador ainda ficam travadas.
    travadas: u8,
    pistas: Vec<Saida>,
    atirou: u32,
    acertou: u32,
    estouros: u8,
}

impl Jogador {
    fn novo(frota: Vec<Posto>, cartas: Vec<Carta>) -> Self {
        let mut navios = [None; CASAS];
        for (k, posto) in frota.iter().enumerate() {
            for c in posto.casas().unwrap_or_default() {
                navios[c as usize] = Some(k);
            }
        }
        Self {
            frota,
            navios,
            tiros: [None; CASAS],
            visto: [None; CASAS],
            anunciados: Vec::new(),
            presos: Vec::new(),
            leituras: Vec::new(),
            nevoa: 0,
            isca: None,
            cartas: cartas.into_iter().map(|carta| CartaSua { carta, usada: false }).collect(),
            travadas: 0,
            pistas: Vec::new(),
            atirou: 0,
            acertou: 0,
            estouros: 0,
        }
    }

    fn casas_do(&self, navio: usize) -> Vec<u8> {
        self.frota[navio].casas().unwrap_or_default()
    }

    fn afundado(&self, navio: usize) -> bool {
        self.casas_do(navio).iter().all(|&c| self.tiros[c as usize].is_some())
    }

    fn vencido(&self) -> bool {
        (0..self.frota.len()).all(|k| self.afundado(k))
    }

    fn livre(&self, casa: u8) -> bool {
        (casa as usize) < CASAS && self.tiros[casa as usize].is_none()
    }

    fn livres(&self) -> usize {
        self.tiros.iter().filter(|t| t.is_none()).count()
    }

    fn tem_livre(&self, carta: Carta) -> bool {
        self.travadas == 0 && self.cartas.iter().any(|c| c.carta == carta && !c.usada)
    }

    fn gasta(&mut self, carta: Carta) {
        for c in self.cartas.iter_mut().filter(|c| c.carta == carta) {
            c.usada = true;
        }
    }

    /// Resultado verdadeiro do tiro na casa, com o navio, como o dono do mar o vê.
    fn verdade(&self, casa: u8) -> (Resultado, Option<usize>) {
        match self.tiros[casa as usize] {
            Some(Tiro::Casco(k)) if self.afundado(k) => (Resultado::Fundo, Some(k)),
            Some(Tiro::Casco(k)) => (Resultado::Acerto, Some(k)),
            Some(Tiro::Isca) => (Resultado::Isca, None),
            Some(Tiro::Agua) | None => (Resultado::Agua, None),
        }
    }

    fn isca_revelada(&self, casa: u8) -> bool {
        self.isca.as_ref().is_some_and(|i| i.revelada && i.casa == casa)
    }

    /// Conta ao rival o resultado do tiro na casa: muda o que ele vê e devolve a versão dele.
    fn conta(&mut self, casa: u8) -> (Resultado, Option<Navio>, Option<Posto>) {
        match self.verdade(casa) {
            (Resultado::Fundo, Some(k)) => {
                if !self.anunciados.contains(&k) {
                    self.anunciados.push(k);
                }
                for c in self.casas_do(k) {
                    self.visto[c as usize] = Some(Marca::Fundo);
                }
                (Resultado::Fundo, Some(self.frota[k].navio), Some(self.frota[k]))
            }
            // Um acerto não diz em qual navio foi; a isca é igual a um acerto até se revelar.
            (Resultado::Acerto | Resultado::Isca, _) if !self.isca_revelada(casa) => {
                self.visto[casa as usize] = Some(Marca::Acerto);
                (Resultado::Acerto, None, None)
            }
            _ => {
                self.visto[casa as usize] = Some(Marca::Agua);
                (Resultado::Agua, None, None)
            }
        }
    }
}

/// Onde a bala vai cair.
#[derive(Clone, Copy, PartialEq)]
enum Queda {
    /// Numa casa ainda não atirada.
    Casa(u8),
    /// Só no canhão: numa casa já atirada. O tiro se perde.
    Repetida(u8),
    /// Só no canhão: fora do mar.
    Fora,
}

/// O que falta acontecer neste turno, em ordem.
#[derive(Clone, Copy)]
enum Tarefa {
    Voo { queda: Queda, ms: u32, bala: Option<Bala> },
    LeCarga(u8),
    Sonar(u8),
    Farol,
    Gaivota,
}

#[derive(Clone, Copy, PartialEq)]
enum Passo {
    /// Esperando o jogador da vez.
    Vez,
    /// Bala no ar.
    Voo {
        queda: Queda,
        ms: u32,
        defendido: bool,
    },
    /// Tempo para as animações; depois segue a agenda.
    Pausa(u32),
    Fim,
}

pub struct Partida {
    lados: [Jogador; 2],
    vez: Lado,
    comecou: Lado,
    rodada: u32,
    tiros: u8,
    arpao: u8,
    carta_jogada: bool,
    /// O próximo tiro é do Arpão.
    no_arpao: bool,
    agenda: VecDeque<Tarefa>,
    passo: Passo,
    voo: u32,
    fim: Option<(Lado, MotivoFim)>,
    motivo: Option<MotivoVez>,
    prazo_ms: Option<u32>,
    /// O vento, quando o tiro comum é de canhão.
    canhao: Option<Ares>,
    sorte: Sorte,
    pub saidas: Vec<(Lado, Saida)>,
}

fn ponto(quem: Lado, de: Lado) -> Quem {
    if quem == de { Quem::Voce } else { Quem::Rival }
}

impl Partida {
    /// `frotas` e `cartas` já validadas. `prazo_ms` é o tempo de turno no duelo.
    pub fn nova(prontos: [(Vec<Posto>, Vec<Carta>); 2], comeca: Lado, prazo_ms: Option<u32>, sorte: Sorte) -> Self {
        Self {
            lados: prontos.map(|(frota, cartas)| Jogador::novo(frota, cartas)),
            vez: comeca,
            comecou: comeca,
            rodada: 1,
            tiros: 1,
            arpao: 0,
            carta_jogada: false,
            no_arpao: false,
            agenda: VecDeque::new(),
            passo: Passo::Vez,
            voo: 0,
            fim: None,
            motivo: None,
            prazo_ms,
            canhao: None,
            sorte,
            saidas: Vec::new(),
        }
    }

    /// O tiro comum passa a ser de canhão, mirado com [`Self::dispara`]. O `nivel` é o do vento.
    pub fn com_canhao(mut self, nivel: Nivel) -> Self {
        self.canhao = Some(Ares::novo(nivel, &mut self.sorte));
        self
    }

    /// Lado que pode agir agora, ou nada se há bala no ar ou animação em curso.
    pub fn vez(&self) -> Option<Lado> {
        (self.passo == Passo::Vez).then_some(self.vez)
    }

    pub fn acabou(&self) -> bool {
        self.passo == Passo::Fim
    }

    /// Quanto esperar antes de chamar [`Self::avanca`]. Só depende do que o atirador já pode ver.
    pub fn espera(&self) -> Option<u32> {
        match self.passo {
            Passo::Voo { ms, .. } => Some(ms + TOLERANCIA_MS),
            Passo::Pausa(ms) => Some(ms),
            Passo::Vez | Passo::Fim => None,
        }
    }

    // ── Comandos ────────────────────────────────────────────────────

    pub fn atira(&mut self, de: Lado, casa: u8) -> Result<(), Codigo> {
        self.confere_vez(de)?;
        // Em sala de canhão, tiro certeiro é só o das cartas.
        if self.canhao.is_some() {
            return Err(Codigo::ForaDeHora);
        }
        self.tiro_certeiro(de, casa)
    }

    fn tiro_certeiro(&mut self, de: Lado, casa: u8) -> Result<(), Codigo> {
        if !self.lados[1 - de].livre(casa) {
            return Err(Codigo::CasaInvalida);
        }
        self.gasta_tiro(de);
        self.agenda.push_back(Tarefa::Voo { queda: Queda::Casa(casa), ms: VOO_MS, bala: None });
        self.segue();
        Ok(())
    }

    /// O tiro de canhão. O navegador diz para onde apontou e com que força; onde a bala cai,
    /// com o vento e o espalhamento, é decidido aqui.
    pub fn dispara(&mut self, de: Lado, giro: f32, forca: f32) -> Result<(), Codigo> {
        self.confere_vez(de)?;
        let Some(ares) = &mut self.canhao else { return Err(Codigo::ForaDeHora) };
        // A folga é para o arredondamento do navegador. Um número que não é número não passa.
        if !(f64::from(giro).abs() <= GIRO_MAX + 0.01 && (0.0..=1.0).contains(&forca)) {
            return Err(Codigo::MiraInvalida);
        }
        let (bala, pouso) = ares.dispara(giro, forca, &mut self.sorte);
        ares.vira(&mut self.sorte);
        let queda = match pouso.casa() {
            Some(casa) if self.lados[1 - de].livre(casa) => Queda::Casa(casa),
            Some(casa) => Queda::Repetida(casa),
            None => Queda::Fora,
        };
        self.gasta_tiro(de);
        self.agenda.push_back(Tarefa::Voo { queda, ms: pouso.ms(), bala: Some(bala) });
        self.segue();
        Ok(())
    }

    /// Tiro certeiro na primeira casa livre, para a vez de quem joga sozinho nunca travar a partida.
    pub fn atira_onde_der(&mut self, de: Lado) -> bool {
        self.confere_vez(de).is_ok() && (0..CASAS as u8).any(|casa| self.tiro_certeiro(de, casa).is_ok())
    }

    fn gasta_tiro(&mut self, de: Lado) {
        if self.arpao > 0 {
            self.arpao -= 1;
        } else {
            self.tiros -= 1;
        }
        self.agiu(de);
    }

    pub fn joga(&mut self, de: Lado, jogada: &Jogada) -> Result<(), Codigo> {
        self.confere_vez(de)?;
        let carta = jogada.carta;
        if carta == Carta::Casco || self.carta_jogada || !self.lados[de].tem_livre(carta) {
            return Err(Codigo::CartaIndisponivel);
        }
        let tarefas = self.mira(de, jogada)?;

        // Daqui em diante a jogada vale.
        let eu = &mut self.lados[de];
        eu.gasta(carta);
        self.carta_jogada = true;
        if carta.tipo() == Tipo::Ataque || carta == Carta::Farol {
            self.tiros -= 1;
        }
        match carta {
            Carta::Arpao => {
                self.no_arpao = true;
                self.arpao = 2;
            }
            Carta::Nevoa => self.lados[de].nevoa = 2,
            Carta::Tentaculo => self.lados[1 - de].travadas = 3,
            Carta::Ressaca => self.tiros += 1,
            Carta::Isca => {
                self.lados[de].isca = jogada.casa.map(|casa| Isca { casa, mordida: false, revelada: false, resta: 2 });
            }
            _ => {}
        }
        self.agiu(de);

        let aberta = CartaVista::Aberta(carta);
        let do_rival = if carta == Carta::Isca { CartaVista::Fechada(Virada::Virada) } else { aberta };
        self.manda(de, Saida::Carta { quem: Quem::Voce, carta: aberta, ms: CARTA_MS });
        self.manda(1 - de, Saida::Carta { quem: Quem::Rival, carta: do_rival, ms: CARTA_MS });
        if let (Carta::Isca, Some(casa)) = (carta, jogada.casa) {
            self.manda(de, Saida::Isca { casa });
        }
        self.agenda.extend(tarefas);
        self.passo = Passo::Pausa(CARTA_MS);
        Ok(())
    }

    /// Confere a mira e devolve o que a carta faz acontecer.
    fn mira(&self, de: Lado, jogada: &Jogada) -> Result<Vec<Tarefa>, Codigo> {
        let mar = &self.lados[1 - de];
        let voo = |casa, ms| Tarefa::Voo { queda: Queda::Casa(casa), ms, bala: None };
        let certo = |vale: bool| if vale { Ok(()) } else { Err(Codigo::CasaInvalida) };
        let Jogada { carta, casa, casas, horiz } = jogada;

        // Cada carta aceita só os campos dela.
        let campos = (casa.is_some(), casas.is_some(), horiz.is_some());
        let espera = match carta {
            Carta::Salva => (false, true, false),
            Carta::Linha => (true, false, true),
            Carta::Arpao | Carta::Carga | Carta::Sonar | Carta::Isca => (true, false, false),
            _ => (false, false, false),
        };
        certo(campos == espera)?;

        Ok(match (carta, casa, casas) {
            (Carta::Salva, _, Some(casas)) => {
                certo(casas.len() == mar.livres().min(3))?;
                certo(casas.iter().all(|&c| mar.livre(c)))?;
                certo((1..casas.len()).all(|k| !casas[..k].contains(&casas[k])))?;
                casas.iter().map(|&c| voo(c, VOO_RAJADA_MS)).collect()
            }
            (Carta::Linha, &Some(casa), _) => {
                let casas = segmento(casa, 4, horiz.unwrap_or_default()).ok_or(Codigo::CasaInvalida)?;
                let tiros: Vec<_> =
                    casas.into_iter().filter(|&c| mar.livre(c)).map(|c| voo(c, VOO_RAJADA_MS)).collect();
                certo(!tiros.is_empty())?;
                tiros
            }
            (Carta::Arpao, &Some(casa), _) => {
                certo(mar.livre(casa))?;
                vec![voo(casa, VOO_MS)]
            }
            (Carta::Carga, &Some(casa), _) => {
                certo(mar.livre(casa))?;
                vec![voo(casa, VOO_MS), Tarefa::LeCarga(casa)]
            }
            (Carta::Sonar, &Some(casa), _) => {
                certo((casa as usize) < CASAS && volta(casa).len() == 9)?;
                vec![Tarefa::Sonar(casa)]
            }
            (Carta::Isca, &Some(casa), _) => {
                let meu = &self.lados[de];
                certo(meu.livre(casa) && meu.navios[casa as usize].is_none())?;
                Vec::new()
            }
            (Carta::Farol, ..) => vec![Tarefa::Farol],
            (Carta::Gaivota, ..) => vec![Tarefa::Gaivota],
            _ => Vec::new(),
        })
    }

    pub fn defende(&mut self, de: Lado, tiro: u32) -> Result<(), Codigo> {
        let livre = self.lados[de].tem_livre(Carta::Casco);
        match &mut self.passo {
            Passo::Voo { defendido, queda: Queda::Casa(_), .. } if de != self.vez && tiro == self.voo => {
                if !livre {
                    return Err(Codigo::CartaIndisponivel);
                }
                *defendido = true;
                Ok(())
            }
            // A bala vai se perder: não há o que defender, e o casco fica guardado.
            Passo::Voo { .. } if de != self.vez && tiro == self.voo => Err(Codigo::CasaInvalida),
            _ => Err(Codigo::Tarde),
        }
    }

    /// O lado perde agora, em qualquer passo da batalha.
    pub fn entrega(&mut self, de: Lado, motivo: MotivoFim) {
        if !self.acabou() {
            self.encerra(1 - de, motivo);
        }
    }

    /// O tempo do turno acabou.
    pub fn estoura(&mut self) {
        if self.passo != Passo::Vez {
            return;
        }
        let de = self.vez;
        self.lados[de].estouros += 1;
        if self.lados[de].estouros >= ESTOUROS {
            return self.encerra(1 - de, MotivoFim::Tempo);
        }
        self.tiros = 0;
        self.arpao = 0;
        self.motivo = Some(MotivoVez::Tempo);
        self.segue();
    }

    fn confere_vez(&self, de: Lado) -> Result<(), Codigo> {
        if self.passo == Passo::Vez && self.vez == de { Ok(()) } else { Err(Codigo::ForaDeHora) }
    }

    fn agiu(&mut self, de: Lado) {
        self.lados[de].estouros = 0;
        self.motivo = None;
    }

    // ── Andamento ───────────────────────────────────────────────────

    /// O tempo de [`Self::espera`] passou.
    pub fn avanca(&mut self) {
        match self.passo {
            Passo::Voo { queda: Queda::Casa(casa), defendido, .. } => self.cai(casa, defendido),
            Passo::Voo { queda: Queda::Repetida(casa), .. } => self.perde(Some(casa), Resultado::Repetida),
            Passo::Voo { queda: Queda::Fora, .. } => self.perde(None, Resultado::Fora),
            Passo::Pausa(_) => self.segue(),
            Passo::Vez | Passo::Fim => {}
        }
    }

    /// Faz a próxima coisa da agenda, ou passa a vez.
    fn segue(&mut self) {
        if let Some((vencedor, motivo)) = self.fim {
            return self.encerra(vencedor, motivo);
        }
        match self.agenda.pop_front() {
            Some(Tarefa::Voo { queda, ms, bala }) => self.lanca(queda, ms, bala),
            Some(Tarefa::LeCarga(casa)) => self.le_carga(casa),
            Some(Tarefa::Sonar(casa)) => self.sonar(casa),
            Some(Tarefa::Farol) => self.farol(),
            Some(Tarefa::Gaivota) => self.gaivota(),
            None if self.tiros > 0 || self.arpao > 0 => self.abre_vez(),
            None => self.passa_a_vez(),
        }
    }

    fn lanca(&mut self, queda: Queda, ms: u32, bala: Option<Bala>) {
        self.voo += 1;
        self.lados[self.vez].atirou += 1;
        self.passo = Passo::Voo { queda, ms, defendido: false };
        let casa = match queda {
            Queda::Casa(casa) | Queda::Repetida(casa) => Some(casa),
            Queda::Fora => None,
        };
        for lado in 0..2 {
            // Só quem disparou vê a própria bala do convés.
            let bala = bala.filter(|_| lado == self.vez);
            self.manda(lado, Saida::Voo { tiro: self.voo, quem: ponto(lado, self.vez), casa, ms, bala });
        }
    }

    /// A bala do canhão não achou casa nova: o tiro se perde e nada muda no mar.
    fn perde(&mut self, casa: Option<u8>, resultado: Resultado) {
        if self.no_arpao {
            self.no_arpao = false;
            self.arpao = 0;
        }
        let (tiro, atirador) = (self.voo, self.vez);
        for lado in 0..2 {
            let quem = ponto(lado, atirador);
            self.manda(lado, Saida::Tiro { tiro, quem, casa, resultado, navio: None, posto: None, ms: TIRO_MS });
        }
        self.passo = Passo::Pausa(TIRO_MS);
    }

    fn cai(&mut self, casa: u8, defendido: bool) {
        let atirador = self.vez;
        let dono = 1 - atirador;
        let alvo = &mut self.lados[dono];

        let (dele, seu) = if defendido {
            alvo.gasta(Carta::Casco);
            let r = (Resultado::Defendido, None, None);
            (r, r)
        } else {
            let na_isca = alvo.isca.as_ref().is_some_and(|i| i.casa == casa && !i.mordida);
            let tiro = match alvo.navios[casa as usize] {
                Some(k) => Tiro::Casco(k),
                None if na_isca => Tiro::Isca,
                None => Tiro::Agua,
            };
            alvo.tiros[casa as usize] = Some(tiro);
            let (resultado, navio) = alvo.verdade(casa);
            let posto = navio.map(|k| alvo.frota[k]);
            let do_dono = (resultado, posto.map(|p| p.navio), posto.filter(|_| resultado == Resultado::Fundo));
            // O tiro que acaba a batalha nunca é escondido.
            let do_atirador = if alvo.nevoa > 0 && !alvo.vencido() {
                alvo.visto[casa as usize] = Some(Marca::Nevoa);
                alvo.presos.push(casa);
                (Resultado::Nevoa, None, None)
            } else {
                alvo.conta(casa)
            };
            if matches!(tiro, Tiro::Casco(_)) {
                self.lados[atirador].acertou += 1;
            }
            (do_atirador, do_dono)
        };

        // Tudo daqui para baixo se guia pelo que o atirador vê, nunca pela verdade.
        let ms = match dele.0 {
            Resultado::Fundo => FUNDO_MS,
            Resultado::Acerto => ACERTO_MS,
            _ => TIRO_MS,
        };
        if self.no_arpao && !matches!(dele.0, Resultado::Acerto | Resultado::Fundo) {
            self.no_arpao = false;
            self.arpao = 0;
        }
        let tiro = self.voo;
        for (lado, (resultado, navio, posto)) in [(atirador, dele), (dono, seu)] {
            let (quem, casa) = (ponto(lado, atirador), Some(casa));
            self.manda(lado, Saida::Tiro { tiro, quem, casa, resultado, navio, posto, ms });
        }

        let mut pausa = ms;
        if self.lados[dono].vencido() {
            self.fim = Some((atirador, MotivoFim::Frota));
        } else if !defendido && self.conta_isca(dono, casa) {
            pausa += ISCA_MS;
        }
        self.passo = Passo::Pausa(pausa);
    }

    /// Depois de mordida, a isca aguenta mais dois tiros. Diz se ela se revelou agora.
    fn conta_isca(&mut self, dono: Lado, tiro: u8) -> bool {
        let alvo = &mut self.lados[dono];
        let Some(isca) = alvo.isca.as_mut().filter(|i| !i.revelada) else { return false };
        if isca.casa == tiro {
            isca.mordida = true;
            return false;
        }
        if !isca.mordida {
            return false;
        }
        isca.resta -= 1;
        if isca.resta > 0 {
            return false;
        }
        isca.revelada = true;
        let casa = isca.casa;
        alvo.visto[casa as usize] = Some(Marca::Agua);
        for lado in 0..2 {
            self.manda(lado, Saida::IscaRevelada { quem: ponto(lado, dono), casa, ms: ISCA_MS });
        }
        true
    }

    // ── Cartas de informação ────────────────────────────────────────

    /// Mostra a cada lado a sua versão e guarda a de quem jogou, para quando ele reconectar.
    fn mostra(&mut self, minha: Saida, do_rival: Saida) {
        self.lados[self.vez].pistas.push(minha.clone());
        self.manda(self.vez, minha);
        self.manda(1 - self.vez, do_rival);
        self.passo = Passo::Pausa(EFEITO_MS);
    }

    fn le_carga(&mut self, casa: u8) {
        let alvo = &mut self.lados[1 - self.vez];
        let casas: Vec<u8> = bracos(casa).into_iter().filter(|&c| alvo.livre(c)).collect();
        let cascos = casas.iter().filter(|&&c| alvo.navios[c as usize].is_some()).count() as u8;
        // A leitura faz parte do resultado do tiro: a névoa também a esconde.
        let na_nevoa = alvo.nevoa > 0;
        if na_nevoa {
            alvo.leituras.push(Leitura { casa, cascos });
        }
        let versao = |quem, cascos| Saida::Carga { quem, casa, casas: casas.clone(), cascos, ms: EFEITO_MS };
        self.mostra(versao(Quem::Voce, (!na_nevoa).then_some(cascos)), versao(Quem::Rival, None));
    }

    fn sonar(&mut self, casa: u8) {
        let alvo = &self.lados[1 - self.vez];
        let casas: Vec<u8> = volta(casa).into_iter().filter(|&c| alvo.livre(c)).collect();
        let achou = casas.iter().any(|&c| alvo.navios[c as usize].is_some());
        let versao = |quem, achou| Saida::Sonar { quem, casa, casas: casas.clone(), achou, ms: EFEITO_MS };
        self.mostra(versao(Quem::Voce, Some(achou)), versao(Quem::Rival, None));
    }

    fn farol(&mut self) {
        let alvo = &mut self.lados[1 - self.vez];
        let candidatas: Vec<u8> = (0..CASAS as u8)
            .filter(|&c| alvo.navios[c as usize].is_some() && alvo.livre(c) && alvo.visto[c as usize].is_none())
            .collect();
        let Some(casa) = self.sorte.escolhe(&candidatas) else { return self.segue() };
        alvo.visto[casa as usize] = Some(Marca::Revelado);
        let versao = |quem| Saida::Farol { quem, casa, ms: EFEITO_MS };
        self.manda(self.vez, versao(Quem::Voce));
        self.manda(1 - self.vez, versao(Quem::Rival));
        self.passo = Passo::Pausa(EFEITO_MS);
    }

    fn gaivota(&mut self) {
        let alvo = &self.lados[1 - self.vez];
        // "Vivo" é pelo que quem jogou já sabe: a névoa não pode vazar um naufrágio por aqui.
        let maior = (0..alvo.frota.len())
            .filter(|k| !alvo.anunciados.contains(k))
            .map(|k| alvo.frota[k])
            .min_by_key(|p| FROTA.iter().position(|n| *n == p.navio));
        let Some(posto) = maior else { return self.segue() };
        let fixa = if posto.horiz { linha(posto.casa) } else { coluna(posto.casa) };
        let outra = match fixa {
            0 => 1,
            9 => 8,
            f if self.sorte.chance(50) => f + 1,
            f => f - 1,
        };
        let (a, b) = (fixa.min(outra), fixa.max(outra));
        let casas: Vec<u8> = [a, b]
            .into_iter()
            .flat_map(|f| (0..LADO).map(move |k| if posto.horiz { f * LADO + k } else { k * LADO + f }))
            .collect();
        let versao = |quem| Saida::Gaivota { quem, casas: casas.clone(), navio: posto.navio, ms: EFEITO_MS };
        self.mostra(versao(Quem::Voce), versao(Quem::Rival));
    }

    // ── Vez ─────────────────────────────────────────────────────────

    fn passa_a_vez(&mut self) {
        let quem = self.vez;
        let rival = 1 - quem;
        self.lados[quem].travadas = self.lados[quem].travadas.saturating_sub(1);
        // A vez já é do outro: se a névoa abrir, a pausa dela vem antes da `vez`.
        self.vez = rival;
        if rival == self.comecou {
            self.rodada += 1;
        }
        self.tiros = 1;
        self.arpao = 0;
        self.no_arpao = false;
        self.carta_jogada = false;
        if self.lados[rival].nevoa > 0 {
            self.lados[rival].nevoa -= 1;
            if self.lados[rival].nevoa == 0 {
                return self.abre_nevoa(rival);
            }
        }
        self.abre_vez();
    }

    fn abre_nevoa(&mut self, dono: Lado) {
        let mar = &mut self.lados[dono];
        let presos = std::mem::take(&mut mar.presos);
        let cargas = std::mem::take(&mut mar.leituras);
        let mut ms = NEVOA_MS;
        let mut tiros = Vec::with_capacity(presos.len());
        for (k, &casa) in presos.iter().enumerate() {
            ms += NEVOA_TIRO_MS;
            // Vários tiros presos no mesmo navio afundado: só o último conta o naufrágio.
            let navio = mar.navios[casa as usize];
            let falta = navio.is_some() && presos[k + 1..].iter().any(|&c| mar.navios[c as usize] == navio);
            let (resultado, navio, posto) = if falta {
                mar.visto[casa as usize] = Some(Marca::Acerto);
                (Resultado::Acerto, None, None)
            } else {
                mar.conta(casa)
            };
            if resultado == Resultado::Fundo {
                ms += NEVOA_FUNDO_MS;
            }
            tiros.push(TiroNaNevoa { casa, resultado, navio, posto });
        }
        for pista in &mut self.lados[1 - dono].pistas {
            if let Saida::Carga { casa, cascos: cascos @ None, .. } = pista {
                *cascos = cargas.iter().find(|l| l.casa == *casa).map(|l| l.cascos);
            }
        }
        self.manda(1 - dono, Saida::NevoaAbriu { quem: Quem::Rival, tiros, cargas, ms });
        self.manda(dono, Saida::NevoaAbriu { quem: Quem::Voce, tiros: Vec::new(), cargas: Vec::new(), ms });
        self.passo = Passo::Pausa(ms);
    }

    fn abre_vez(&mut self) {
        self.passo = Passo::Vez;
        for lado in 0..2 {
            self.manda(lado, Saida::Vez(self.descreve_vez(lado)));
        }
    }

    /// Manda a primeira `vez` da batalha.
    pub fn comeca(&mut self) {
        self.abre_vez();
    }

    fn descreve_vez(&self, lado: Lado) -> Vez {
        let (eu, rival) = (&self.lados[lado], &self.lados[1 - lado]);
        Vez {
            quem: ponto(lado, self.vez),
            tiros: self.tiros,
            arpao: self.arpao,
            carta_jogada: self.carta_jogada,
            suas_travadas: eu.travadas,
            rival_travadas: rival.travadas,
            sua_nevoa: eu.nevoa,
            rival_nevoa: rival.nevoa,
            rodada: self.rodada,
            prazo_ms: self.prazo_ms,
            motivo: self.motivo,
            vento: self.canhao.as_ref().map(Ares::vento),
        }
    }

    fn encerra(&mut self, vencedor: Lado, motivo: MotivoFim) {
        self.passo = Passo::Fim;
        self.agenda.clear();
        for lado in 0..2 {
            let resultado = if lado == vencedor { Desfecho::Vitoria } else { Desfecho::Derrota };
            let eu = &self.lados[lado];
            let numeros = Numeros { tiros: eu.atirou, acertos: eu.acertou, rodadas: self.rodada };
            self.manda(lado, Saida::Fim { resultado, motivo, numeros });
        }
    }

    fn manda(&mut self, lado: Lado, saida: Saida) {
        self.saidas.push((lado, saida));
    }

    // ── Retrato ─────────────────────────────────────────────────────

    /// A partida inteira como este lado a conhece.
    pub fn retrato(&self, lado: Lado) -> Retrato {
        let (eu, rival) = (&self.lados[lado], &self.lados[1 - lado]);
        let marcada = |casa: usize, marca| CasaMarcada { casa: casa as u8, marca };
        Retrato {
            frota: (eu.frota.iter().enumerate())
                .map(|(k, p)| NavioSeu { navio: p.navio, casa: p.casa, horiz: p.horiz, afundado: eu.afundado(k) })
                .collect(),
            seu_mar: (0..CASAS)
                .filter(|&c| eu.tiros[c].is_some())
                .map(|c| {
                    let marca = match eu.verdade(c as u8).0 {
                        Resultado::Fundo => Marca::Fundo,
                        Resultado::Acerto => Marca::Acerto,
                        // Revelada, a isca vira água para os dois.
                        Resultado::Isca if eu.isca.as_ref().is_some_and(|i| !i.revelada) => Marca::Isca,
                        _ => Marca::Agua,
                    };
                    marcada(c, marca)
                })
                .collect(),
            mar_rival: (0..CASAS).filter_map(|c| rival.visto[c].map(|m| marcada(c, m))).collect(),
            afundados_rival: rival.anunciados.iter().map(|&k| rival.frota[k]).collect(),
            cartas: eu.cartas.clone(),
            cartas_rival: rival.cartas.iter().filter(|c| !c.usada).count() as u8,
            isca: (eu.isca.as_ref().filter(|i| !i.revelada)).map(|i| IscaSua { casa: i.casa, mordida: i.mordida }),
            pistas: eu.pistas.clone(),
            vez: self.vez().map(|_| self.descreve_vez(lado)),
        }
    }
}
