//! A Maré, a adversária do jogo. Só sabe o que as mensagens dela contam.

use crate::canhao::{centro, mira};
use crate::protocolo::{CartaVista, Entrada, Jogada, Nivel, Quem, Resultado, Saida, Vento, Vez};
use crate::regras::{CASAS, Carta, FROTA, Navio, Posto, sorteia_cartas, sorteia_frota};
use crate::sorte::Sorte;

/// Um conjunto de casas, um bit por casa.
type Casas = u128;

const TODAS: Casas = (1 << CASAS) - 1;
const COLUNA_A: Casas = {
    let (mut m, mut l) = (0, 0);
    while l < 10 {
        m |= 1 << (l * 10);
        l += 1;
    }
    m
};
const COLUNA_J: Casas = COLUNA_A << 9;

/// Nota de uma casa em que há navio com certeza, ou quase.
const CERTA: u64 = 1 << 40;
/// A partir desta nota a Maré está caçando: vai na melhor, sem sortear.
const CACA: u64 = 1000;
/// Pistas guardadas: numa partida de verdade há no máximo duas.
const PISTAS: usize = 4;

fn bit(casa: u8) -> Casas {
    if (casa as usize) < CASAS { 1 << casa } else { 0 }
}

fn junta(casas: &[u8]) -> Casas {
    casas.iter().fold(0, |m, &c| m | bit(c))
}

/// As casas do conjunto, em ordem.
fn cada(mut m: Casas) -> impl Iterator<Item = u8> {
    std::iter::from_fn(move || {
        (m != 0).then(|| {
            let casa = m.trailing_zeros() as u8;
            m &= m - 1;
            casa
        })
    })
}

fn leste(m: Casas) -> Casas {
    ((m & !COLUNA_J) << 1) & TODAS
}

fn oeste(m: Casas) -> Casas {
    (m & !COLUNA_A) >> 1
}

fn sul(m: Casas) -> Casas {
    (m << 10) & TODAS
}

fn norte(m: Casas) -> Casas {
    m >> 10
}

/// O conjunto e tudo o que encosta nele, diagonais inclusive.
fn volta(m: Casas) -> Casas {
    let faixa = m | leste(m) | oeste(m);
    faixa | sul(faixa) | norte(faixa)
}

/// Os vizinhos de lado.
fn cruz(m: Casas) -> Casas {
    leste(m) | oeste(m) | sul(m) | norte(m)
}

/// `n` casas seguidas a partir de `casa`, se couberem no mar.
fn forma(casa: u8, n: u8, horiz: bool) -> Option<Casas> {
    let inicio = if horiz { casa % 10 } else { casa / 10 };
    if casa as usize >= CASAS || inicio + n > 10 {
        return None;
    }
    let base = if horiz { (1 << n) - 1 } else { COLUNA_A & ((1 << (10 * n as u32)) - 1) };
    Some(base << casa)
}

fn indice(navio: Navio) -> usize {
    FROTA.iter().position(|&n| n == navio).unwrap_or(0)
}

/// O que uma carta contou sobre um grupo de casas.
#[derive(Clone, Copy)]
struct Pista {
    casas: Casas,
    cascos: u32,
    /// `cascos` é a conta certa; senão, é o mínimo.
    exata: bool,
}

/// O que as mensagens contaram do mar do jogador. As deduções saem daqui a cada jogada,
/// para uma isca revelada não deixar rastro.
#[derive(Default)]
struct Mar {
    atirada: Casas,
    agua: Casas,
    acerto: Casas,
    fundo: Casas,
    iscas: Casas,
    revelada: Casas,
    afundados: [bool; 5],
    /// Da Gaivota, por navio: a faixa e o sentido.
    faixas: [Option<(Casas, bool)>; 5],
    pistas: Vec<Pista>,
    /// Cargas esperando a névoa abrir: a casa e os braços lidos.
    presas: Vec<(u8, Casas)>,
}

/// As deduções de uma jogada.
struct Saber {
    /// Água com certeza, atirada ou não.
    seca: Casas,
    /// Navio com certeza e ainda não atirado.
    certas: Casas,
    /// Acertos sem naufrágio anunciado.
    abertos: Casas,
    /// Onde uma pista diz que há navio, sem dizer a casa.
    procuradas: Casas,
}

impl Mar {
    fn anota(&mut self, casa: u8, resultado: Resultado, posto: Option<Posto>) {
        let b = bit(casa);
        // Casa defendida segue livre, e a bala de canhão que se perde não conta nada de novo.
        if matches!(resultado, Resultado::Defendido | Resultado::Repetida | Resultado::Fora) {
            return;
        }
        self.atirada |= b;
        match (resultado, posto) {
            (Resultado::Agua, _) => self.agua |= b,
            (Resultado::Fundo, Some(p)) => {
                let navio = p.casas().map_or(b, |cs| junta(&cs));
                self.fundo |= navio;
                self.atirada |= navio;
                self.afundados[indice(p.navio)] = true;
            }
            (Resultado::Acerto | Resultado::Isca | Resultado::Fundo, _) => self.acerto |= b & !self.iscas,
            (Resultado::Nevoa | Resultado::Defendido | Resultado::Repetida | Resultado::Fora, _) => {}
        }
    }

    fn esquece_isca(&mut self, casa: u8) {
        let b = bit(casa);
        self.iscas |= b;
        self.atirada |= b;
        self.acerto &= !b;
        self.agua |= b;
    }

    fn guarda(&mut self, pista: Pista) {
        if self.pistas.len() < PISTAS {
            self.pistas.push(pista);
        }
    }

    fn livres(&self) -> Casas {
        TODAS & !self.atirada
    }

    fn saber(&self) -> Saber {
        // Navios não se encostam: a volta de um afundado é água.
        let mut seca = self.agua | (volta(self.fundo) & !self.fundo);
        let mut certas = self.revelada;
        let mut procuradas = 0;
        let navio = self.acerto | self.fundo | self.revelada;
        for p in &self.pistas {
            let sabidos = (p.casas & navio).count_ones();
            let resto = p.casas & !navio & !seca & !self.atirada;
            if sabidos >= p.cascos {
                if p.exata {
                    seca |= resto;
                }
            } else if resto.count_ones() <= p.cascos - sabidos {
                certas |= resto;
            } else {
                procuradas |= resto;
            }
        }
        Saber {
            seca,
            certas: certas & !seca & !self.atirada,
            abertos: self.acerto & !self.fundo,
            procuradas: procuradas & !seca,
        }
    }

    /// Mapa da Tormenta: em quantas posições cada navio vivo cobre cada casa.
    fn calor(&self, s: &Saber) -> [u64; CASAS] {
        let mut nota = [0; CASAS];
        let fechada = s.seca | self.fundo;
        let sabidos = s.abertos | s.certas;
        let livres = self.livres();
        for (k, navio) in FROTA.iter().enumerate() {
            if self.afundados[k] {
                continue;
            }
            // Sem posição que respeite tudo (uma isca engana), afrouxa em vez de desistir.
            for rigor in [true, false] {
                let mut coube = false;
                for casa in 0..CASAS as u8 {
                    for horiz in [true, false] {
                        let Some(f) = forma(casa, navio.tamanho(), horiz) else { continue };
                        if f & fechada != 0 {
                            continue;
                        }
                        if self.faixas[k].is_some_and(|(faixa, h)| h != horiz || f & !faixa != 0) {
                            continue;
                        }
                        // Não encosta em outro navio, nem está todo atingido sem ter afundado.
                        if rigor && (volta(f) & !f & sabidos != 0 || f & !s.abertos == 0) {
                            continue;
                        }
                        coube = true;
                        let mut peso = 1u64 << (4 * (f & sabidos).count_ones().min(5));
                        if f & s.procuradas != 0 {
                            peso *= 3;
                        }
                        for c in cada(f & livres) {
                            nota[c as usize] += peso;
                        }
                    }
                }
                if coube {
                    break;
                }
            }
        }
        for c in cada(s.certas) {
            nota[c as usize] += CERTA;
        }
        nota
    }

    /// Notas da Ressaca: cerca os acertos, segue a linha; na procura, pesos leves.
    fn faro(&self, s: &Saber) -> [u64; CASAS] {
        let mut nota = [0; CASAS];
        for c in cada(self.livres() & !s.seca) {
            let b = bit(c);
            let mut n = if (c / 10 + c % 10) % 2 == 0 { 5 } else { 3 };
            if s.procuradas & b != 0 {
                n += 12;
            }
            if (0..5).any(|k| !self.afundados[k] && self.faixas[k].is_some_and(|(f, _)| f & b != 0)) {
                n += 4;
            }
            nota[c as usize] = n;
        }
        let livres = self.livres() & !s.seca;
        let abertos = s.abertos;
        for c in cada(cruz(abertos) & livres) {
            nota[c as usize] += CACA;
        }
        // Dois acertos em linha dão o sentido: as pontas valem mais.
        let passos: [fn(Casas) -> Casas; 4] = [leste, oeste, sul, norte];
        for anda in passos {
            let mut ponta = anda(anda(abertos) & abertos);
            // Atravessa o resto da linha (e o que a névoa escondeu) até a primeira casa livre.
            for _ in 0..4 {
                for c in cada(ponta & livres) {
                    nota[c as usize] += 2 * CACA;
                }
                ponta = anda(ponta & self.atirada & !s.seca);
            }
        }
        for c in cada(s.certas) {
            nota[c as usize] += CERTA;
        }
        nota
    }
}

pub struct Mare {
    nivel: Nivel,
    sorte: Sorte,
    /// Os navios dela.
    frota: Vec<Casas>,
    /// Cartas ainda na mão.
    mao: Vec<Carta>,
    /// Tiros que caíram no mar dela.
    atingidas: Casas,
    mar: Mar,
    vez: Option<Vez>,
}

impl Mare {
    pub fn nova(nivel: Nivel, sorte: Sorte) -> Self {
        Self { nivel, sorte, frota: Vec::new(), mao: Vec::new(), atingidas: 0, mar: Mar::default(), vez: None }
    }

    /// Esconde a frota e escolhe as cartas.
    pub fn prepara(&mut self) -> (Vec<Posto>, Vec<Carta>) {
        let frota = sorteia_frota(&mut self.sorte);
        let cartas = sorteia_cartas(&mut self.sorte);
        self.frota = frota.iter().map(|p| p.casas().map_or(0, |cs| junta(&cs))).collect();
        self.mao.clone_from(&cartas);
        self.atingidas = 0;
        self.mar = Mar::default();
        self.vez = None;
        (frota, cartas)
    }

    /// Tudo o que a Maré fica sabendo passa por aqui, já filtrado para ela.
    pub fn recebe(&mut self, saida: &Saida) {
        match saida {
            Saida::Vez(v) => self.vez = Some(v.clone()),
            &Saida::Tiro { quem: Quem::Voce, casa: Some(casa), resultado, posto, .. } => {
                self.mar.anota(casa, resultado, posto);
            }
            &Saida::Tiro { quem: Quem::Rival, casa: Some(casa), resultado, .. } => match resultado {
                Resultado::Defendido => self.gasta(Carta::Casco),
                Resultado::Repetida | Resultado::Fora => {}
                _ => self.atingidas |= bit(casa),
            },
            &Saida::IscaRevelada { quem: Quem::Rival, casa, .. } => self.mar.esquece_isca(casa),
            Saida::NevoaAbriu { quem: Quem::Rival, tiros, cargas, .. } => {
                for t in tiros {
                    self.mar.anota(t.casa, t.resultado, t.posto);
                }
                for l in cargas {
                    if let Some(k) = self.mar.presas.iter().position(|&(casa, _)| casa == l.casa) {
                        let (_, casas) = self.mar.presas.swap_remove(k);
                        self.mar.guarda(Pista { casas, cascos: l.cascos.into(), exata: true });
                    }
                }
            }
            &Saida::Carta { quem: Quem::Voce, carta: CartaVista::Aberta(carta), .. } => self.gasta(carta),
            Saida::Carga { quem: Quem::Voce, casa, casas, cascos, .. } => match *cascos {
                Some(n) => self.mar.guarda(Pista { casas: junta(casas), cascos: n.into(), exata: true }),
                None if self.mar.presas.len() < PISTAS => self.mar.presas.push((*casa, junta(casas))),
                None => {}
            },
            Saida::Sonar { quem: Quem::Voce, casas, achou: Some(achou), .. } => {
                self.mar.guarda(Pista { casas: junta(casas), cascos: u32::from(*achou), exata: !achou });
            }
            &Saida::Farol { quem: Quem::Voce, casa, .. } => self.mar.revelada |= bit(casa),
            Saida::Gaivota { quem: Quem::Voce, casas, navio, .. } => {
                // Faixa de linhas vem com casas vizinhas na lista; de colunas, de 10 em 10.
                let horiz = matches!(casas[..], [a, b, ..] if a.checked_add(1) == Some(b));
                self.mar.faixas[indice(*navio)] = Some((junta(casas), horiz));
            }
            _ => {}
        }
    }

    /// A próxima jogada: `Atirar` (ou `Disparar`, em sala de canhão) ou `Carta`.
    pub fn joga(&mut self) -> Entrada {
        let s = self.mar.saber();
        let nota = match self.nivel {
            Nivel::Calmaria => [0; CASAS],
            Nivel::Ressaca => self.mar.faro(&s),
            Nivel::Tormenta => self.mar.calor(&s),
        };
        if let Some(jogada) = self.carta(&s, &nota) {
            self.gasta(jogada.carta);
            if let Some(vez) = &mut self.vez {
                vez.carta_jogada = true;
            }
            return Entrada::Carta(jogada);
        }
        let casa = match self.nivel {
            Nivel::Calmaria => self.a_esmo(&s),
            _ => self.mira(&nota, self.mar.livres(), s.seca),
        };
        let casa = casa.unwrap_or(0);
        // Em sala de canhão a `vez` traz o vento: a Maré mira como qualquer um.
        match self.vez.as_ref().and_then(|v| v.vento) {
            Some(vento) => self.aponta(casa, vento),
            None => Entrada::Atirar { casa },
        }
    }

    /// Mira o canhão na casa. A Maré desconta o vento, mas a mão dela treme mais ou menos conforme
    /// o nível; o espalhamento do canhão vem por cima, como para qualquer um.
    fn aponta(&mut self, casa: u8, vento: Vento) -> Entrada {
        let tremor = match self.nivel {
            Nivel::Calmaria => 0.55,
            Nivel::Ressaca => 0.42,
            Nivel::Tormenta => 0.3,
        };
        let (x, z) = centro(casa);
        let (x, z) = (x + self.sorte.sino() * tremor, z + self.sorte.sino() * tremor);
        let (giro, forca) = mira(x, z, (vento.x.into(), vento.z.into()));
        Entrada::Disparar { giro, forca }
    }

    /// Há uma bala no ar contra a Maré: usa o Casco reforçado?
    pub fn defende(&mut self, casa: u8) -> bool {
        let travada = self.vez.as_ref().is_some_and(|v| v.suas_travadas > 0);
        let b = bit(casa);
        if travada || !self.mao.contains(&Carta::Casco) || self.atingidas & b != 0 {
            return false;
        }
        let Some(&navio) = self.frota.iter().find(|&&n| n & b != 0) else { return false };
        let afundaria = navio & !self.atingidas == b;
        let (comum, ultima) = match self.nivel {
            Nivel::Calmaria => (12, 30),
            Nivel::Ressaca => (25, 65),
            Nivel::Tormenta => (35, 95),
        };
        self.sorte.chance(if afundaria { ultima } else { comum })
    }

    fn gasta(&mut self, carta: Carta) {
        self.mao.retain(|&c| c != carta);
    }

    // ── Mira ────────────────────────────────────────────────────────

    fn uma_de(&mut self, casas: Casas) -> Option<u8> {
        let n = casas.count_ones() as usize;
        (n > 0).then(|| self.sorte.ate(n)).and_then(|k| cada(casas).nth(k))
    }

    /// A Calmaria atira ao acaso e só às vezes insiste ao lado de um acerto.
    fn a_esmo(&mut self, s: &Saber) -> Option<u8> {
        let livres = self.mar.livres();
        if s.certas != 0 && self.sorte.chance(50) {
            return self.uma_de(s.certas);
        }
        let ao_lado = cruz(s.abertos) & livres;
        if ao_lado != 0 && self.sorte.chance(30) {
            return self.uma_de(ao_lado);
        }
        self.uma_de(livres)
    }

    /// Entre `casas`, fugindo da água certa: a melhor nota se há caça (empate sorteado),
    /// senão um sorteio com as notas por peso.
    fn mira(&mut self, nota: &[u64; CASAS], casas: Casas, seca: Casas) -> Option<u8> {
        let boas = if casas & !seca != 0 { casas & !seca } else { casas };
        let maior = cada(boas).map(|c| nota[c as usize]).max()?;
        if self.nivel == Nivel::Tormenta || maior >= CACA {
            let empatadas = cada(boas).filter(|&c| nota[c as usize] == maior).fold(0, |m, c| m | bit(c));
            return self.uma_de(empatadas);
        }
        let total: u64 = cada(boas).map(|c| nota[c as usize] + 1).sum();
        let mut resta = self.sorte.ate(total as usize) as u64;
        cada(boas).find(|&c| {
            let peso = nota[c as usize] + 1;
            let aqui = resta < peso;
            resta = resta.saturating_sub(peso);
            aqui
        })
    }

    /// A melhor de uma lista de miras pontuadas, com empate sorteado.
    fn melhor<T: Copy>(&mut self, miras: impl Iterator<Item = (u64, T)>) -> Option<T> {
        let (mut topo, mut iguais, mut dela) = (0, 0, None);
        for (pontos, mira) in miras {
            if dela.is_none() || pontos > topo {
                (topo, iguais, dela) = (pontos, 1, Some(mira));
            } else if pontos == topo {
                iguais += 1;
                if self.sorte.ate(iguais) == 0 {
                    dela = Some(mira);
                }
            }
        }
        dela
    }

    // ── Cartas ──────────────────────────────────────────────────────

    /// A carta deste turno, se a Maré quiser e puder jogar uma.
    fn carta(&mut self, s: &Saber, nota: &[u64; CASAS]) -> Option<Jogada> {
        let v = self.vez.as_ref()?;
        // Nada de carta no primeiro turno.
        let pode = v.quem == Quem::Voce && !v.carta_jogada && v.suas_travadas == 0 && v.tiros > 0 && v.arpao == 0;
        if !pode || v.rodada < 2 || self.mar.livres() == 0 {
            return None;
        }
        let rodada = v.rodada;
        match self.nivel {
            Nivel::Calmaria => {
                if !self.sorte.chance(12) {
                    return None;
                }
                let k = (!self.mao.is_empty()).then(|| self.sorte.ate(self.mao.len()))?;
                self.monta(self.mao[k], s, nota)
            }
            Nivel::Ressaca | Nivel::Tormenta => {
                let atenta = self.nivel == Nivel::Tormenta;
                // Informação primeiro, ataque por último.
                const ORDEM: [Carta; 11] = [
                    Carta::Sonar,
                    Carta::Gaivota,
                    Carta::Farol,
                    Carta::Isca,
                    Carta::Nevoa,
                    Carta::Tentaculo,
                    Carta::Arpao,
                    Carta::Ressaca,
                    Carta::Carga,
                    Carta::Linha,
                    Carta::Salva,
                ];
                for carta in ORDEM {
                    if !self.mao.contains(&carta) || !self.cabe(carta, s, rodada) {
                        continue;
                    }
                    if self.sorte.chance(if atenta { 90 } else { 30 })
                        && let Some(jogada) = self.monta(carta, s, nota)
                    {
                        return Some(jogada);
                    }
                }
                None
            }
        }
    }

    /// A hora é boa para esta carta?
    fn cabe(&self, carta: Carta, s: &Saber, rodada: u32) -> bool {
        let atenta = self.nivel == Nivel::Tormenta;
        let caca = s.abertos | s.certas != 0;
        let meus = self.frota.iter().fold(0, |m, &n| m | n);
        let ferida = self.frota.iter().any(|&n| n & self.atingidas != 0 && n & !self.atingidas != 0);
        let atras = (meus & self.atingidas).count_ones() > (self.mar.acerto | self.mar.fundo).count_ones();
        match carta {
            Carta::Sonar | Carta::Gaivota => !atenta || !caca,
            Carta::Farol => !caca,
            Carta::Arpao => caca || rodada >= if atenta { 12 } else { 6 },
            Carta::Carga => !atenta || !caca || rodada >= 12,
            Carta::Nevoa | Carta::Tentaculo => atras || ferida || rodada >= 10,
            Carta::Ressaca => caca || rodada >= 8,
            Carta::Isca | Carta::Linha | Carta::Salva => true,
            Carta::Casco => false,
        }
    }

    /// Escolhe a mira. A Calmaria mira ao acaso.
    fn monta(&mut self, carta: Carta, s: &Saber, nota: &[u64; CASAS]) -> Option<Jogada> {
        let calma = self.nivel == Nivel::Calmaria;
        let livres = self.mar.livres();
        let boas = livres & !s.seca;
        // O que vale mirar num grupo de casas.
        let soma = |m: Casas| {
            if calma { 0 } else { cada(m & boas).fold(0u64, |t, c| t.saturating_add(nota[c as usize])) }
        };
        Some(match carta {
            Carta::Casco => return None,
            Carta::Salva => {
                let mut casas = Vec::with_capacity(3);
                let mut restam = livres;
                while casas.len() < 3 && restam != 0 {
                    let casa = if calma { self.uma_de(restam) } else { self.mira(nota, restam, s.seca) }?;
                    restam &= !bit(casa);
                    casas.push(casa);
                }
                Jogada::salva(casas)
            }
            Carta::Linha => {
                let linhas = (0..CASAS as u8)
                    .flat_map(|c| [(c, true), (c, false)])
                    .filter_map(|(c, h)| Some((forma(c, 4, h)?, c, h)))
                    .filter(|&(f, ..)| f & livres != 0)
                    .map(|(f, c, h)| (soma(f), (c, h)));
                let (casa, horiz) = self.melhor(linhas)?;
                Jogada::linha(casa, horiz)
            }
            Carta::Arpao => {
                let casa = if calma { self.uma_de(livres) } else { self.mira(nota, livres, s.seca) }?;
                Jogada::em(carta, casa)
            }
            Carta::Carga => {
                // O tiro conta em dobro; os braços, pela leitura.
                let miras = cada(boas).map(|c| (soma(bit(c)).saturating_mul(2) + soma(cruz(bit(c))), c));
                let casa = self.melhor(miras).or_else(|| self.uma_de(livres))?;
                Jogada::em(carta, casa)
            }
            Carta::Sonar => {
                let centros = (1..9u8).flat_map(|l| (1..9u8).map(move |c| l * 10 + c));
                let casa = self.melhor(centros.map(|c| (soma(volta(bit(c))), c)))?;
                Jogada::em(carta, casa)
            }
            Carta::Isca => {
                let meus = self.frota.iter().fold(0, |m, &n| m | n);
                let agua = TODAS & !meus & !self.atingidas;
                // Longe dos navios dela e de tiros: parece um navio de verdade.
                let longe = agua & !volta(meus) & !volta(self.atingidas);
                let casa = self.uma_de(if calma || longe == 0 { agua } else { longe })?;
                Jogada::em(carta, casa)
            }
            Carta::Farol | Carta::Gaivota | Carta::Nevoa | Carta::Tentaculo | Carta::Ressaca => Jogada::simples(carta),
        })
    }
}
