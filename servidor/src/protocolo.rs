//! As mensagens de `docs/protocolo.md`. Cada `Saida` já nasce na versão de quem vai receber.

use serde::{Deserialize, Serialize};

use crate::regras::{Carta, Navio, Posto};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Modo {
    Mare,
    Duelo,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Nivel {
    Calmaria,
    Ressaca,
    Tormenta,
}

// ── Do cliente ──────────────────────────────────────────────────────

// As variantes sem campo levam chaves: só assim o serde recusa campo a mais nelas.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(tag = "t", rename_all = "snake_case", deny_unknown_fields)]
pub enum Entrada {
    Criar {
        modo: Modo,
        #[serde(default)]
        nivel: Option<Nivel>,
        /// Sala de tiro de canhão: o tiro comum é mirado, com `disparar`.
        #[serde(default)]
        canhao: bool,
    },
    Entrar {
        codigo: String,
    },
    Voltar {
        codigo: String,
        ficha: String,
    },
    Pronto {
        frota: Vec<Posto>,
        cartas: Vec<Carta>,
    },
    Atirar {
        casa: u8,
    },
    /// O tiro de canhão: para onde o cano aponta (radianos) e a força, de 0 a 1.
    Disparar {
        giro: f32,
        forca: f32,
    },
    Carta(Jogada),
    Defender {
        tiro: u32,
    },
    Desistir {},
    Revanche {},
    Sair {},
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Jogada {
    pub carta: Carta,
    #[serde(default)]
    pub casa: Option<u8>,
    #[serde(default)]
    pub casas: Option<Vec<u8>>,
    #[serde(default)]
    pub horiz: Option<bool>,
}

impl Jogada {
    pub fn simples(carta: Carta) -> Self {
        Self { carta, casa: None, casas: None, horiz: None }
    }

    pub fn em(carta: Carta, casa: u8) -> Self {
        Self { casa: Some(casa), ..Self::simples(carta) }
    }

    pub fn salva(casas: Vec<u8>) -> Self {
        Self { casas: Some(casas), ..Self::simples(Carta::Salva) }
    }

    pub fn linha(casa: u8, horiz: bool) -> Self {
        Self { horiz: Some(horiz), ..Self::em(Carta::Linha, casa) }
    }
}

// ── Do servidor ─────────────────────────────────────────────────────

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Quem {
    Voce,
    Rival,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum EstadoRival {
    Esperando,
    Presente,
    Ausente,
    Saiu,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FaseSala {
    Espera,
    Preparo,
    Batalha,
    Fim,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Resultado {
    Agua,
    Acerto,
    Fundo,
    Defendido,
    Nevoa,
    Isca,
    /// Só no canhão: a bala caiu numa casa já atirada.
    Repetida,
    /// Só no canhão: a bala caiu fora do mar.
    Fora,
}

/// O que se vê numa casa. A mesma casa pode ter marca diferente para cada lado.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Marca {
    Agua,
    Acerto,
    Fundo,
    Nevoa,
    Isca,
    Revelado,
}

/// Nome da carta para quem recebe: a isca do rival chega como `virada`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum CartaVista {
    Aberta(Carta),
    Fechada(Virada),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Virada {
    Virada,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Desfecho {
    Vitoria,
    Derrota,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MotivoFim {
    Frota,
    Desistencia,
    Abandono,
    Tempo,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MotivoVez {
    Tempo,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MotivoEncerrada {
    Saiu,
    Tempo,
    OutraConexao,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Codigo {
    SalaNaoExiste,
    Lotado,
    MuitasTentativas,
    ForaDeHora,
    FrotaInvalida,
    CartasInvalidas,
    CasaInvalida,
    MiraInvalida,
    CartaIndisponivel,
    Tarde,
}

impl Codigo {
    pub fn texto(self) -> &'static str {
        match self {
            Codigo::SalaNaoExiste => "Sala não encontrada.",
            Codigo::Lotado => "O mar está cheio. Tente daqui a pouco.",
            Codigo::MuitasTentativas => "Muitas tentativas. Espere um minuto.",
            Codigo::ForaDeHora => "Ainda não é a hora.",
            Codigo::FrotaInvalida => "Essa frota não vale.",
            Codigo::CartasInvalidas => "Escolha três cartas, uma de cada tipo.",
            Codigo::CasaInvalida => "Essa casa não vale.",
            Codigo::MiraInvalida => "O canhão não aponta para aí.",
            Codigo::CartaIndisponivel => "Essa carta não está livre.",
            Codigo::Tarde => "Tarde demais para defender.",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Numeros {
    pub tiros: u32,
    pub acertos: u32,
    pub rodadas: u32,
}

/// Vento em casas por segundo, no mundo de quem atira: `x` cresce para a direita (coluna J)
/// e `z` para perto do atirador (linha 10).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Vento {
    pub x: f32,
    pub z: f32,
}

/// O disparo de canhão como saiu de verdade, com o vento que a bala pegou.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Bala {
    pub giro: f32,
    pub elev: f32,
    pub vel: f32,
    pub vento: Vento,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Vez {
    pub quem: Quem,
    pub tiros: u8,
    pub arpao: u8,
    pub carta_jogada: bool,
    pub suas_travadas: u8,
    pub rival_travadas: u8,
    pub sua_nevoa: u8,
    pub rival_nevoa: u8,
    pub rodada: u32,
    pub prazo_ms: Option<u32>,
    pub motivo: Option<MotivoVez>,
    /// Só em sala de canhão.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vento: Option<Vento>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct TiroNaNevoa {
    pub casa: u8,
    pub resultado: Resultado,
    pub navio: Option<Navio>,
    pub posto: Option<Posto>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Leitura {
    pub casa: u8,
    pub cascos: u8,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CasaMarcada {
    pub casa: u8,
    pub marca: Marca,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct NavioSeu {
    pub navio: Navio,
    pub casa: u8,
    pub horiz: bool,
    pub afundado: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CartaSua {
    pub carta: Carta,
    pub usada: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct IscaSua {
    pub casa: u8,
    pub mordida: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Retrato {
    pub frota: Vec<NavioSeu>,
    pub seu_mar: Vec<CasaMarcada>,
    pub mar_rival: Vec<CasaMarcada>,
    pub afundados_rival: Vec<Posto>,
    pub cartas: Vec<CartaSua>,
    pub cartas_rival: u8,
    pub isca: Option<IscaSua>,
    pub pistas: Vec<Saida>,
    pub vez: Option<Vez>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "t", rename_all = "snake_case")]
pub enum Saida {
    Sala {
        codigo: String,
        ficha: String,
        modo: Modo,
        nivel: Option<Nivel>,
        /// Só vem em sala de canhão.
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        canhao: bool,
    },
    Rival {
        estado: EstadoRival,
        pronto: bool,
        prazo_ms: Option<u32>,
    },
    Preparo {
        prazo_ms: Option<u32>,
    },
    Pronto {},
    Estado {
        fase: FaseSala,
        pronto: bool,
        rival_presente: bool,
        rival_pronto: bool,
        batalha: Option<Box<Retrato>>,
    },
    Vez(Vez),
    Voo {
        tiro: u32,
        quem: Quem,
        /// Nulo quando a bala do canhão vai cair fora do mar.
        casa: Option<u8>,
        ms: u32,
        /// Só para quem disparou o canhão.
        #[serde(skip_serializing_if = "Option::is_none")]
        bala: Option<Bala>,
    },
    Tiro {
        tiro: u32,
        quem: Quem,
        casa: Option<u8>,
        resultado: Resultado,
        navio: Option<Navio>,
        posto: Option<Posto>,
        ms: u32,
    },
    IscaRevelada {
        quem: Quem,
        casa: u8,
        ms: u32,
    },
    NevoaAbriu {
        quem: Quem,
        tiros: Vec<TiroNaNevoa>,
        cargas: Vec<Leitura>,
        ms: u32,
    },
    Carta {
        quem: Quem,
        carta: CartaVista,
        ms: u32,
    },
    Carga {
        quem: Quem,
        casa: u8,
        casas: Vec<u8>,
        cascos: Option<u8>,
        ms: u32,
    },
    Isca {
        casa: u8,
    },
    Sonar {
        quem: Quem,
        casa: u8,
        casas: Vec<u8>,
        achou: Option<bool>,
        ms: u32,
    },
    Farol {
        quem: Quem,
        casa: u8,
        ms: u32,
    },
    Gaivota {
        quem: Quem,
        casas: Vec<u8>,
        navio: Navio,
        ms: u32,
    },
    Fim {
        resultado: Desfecho,
        motivo: MotivoFim,
        numeros: Numeros,
    },
    Revanche {
        quem: Quem,
    },
    Encerrada {
        motivo: MotivoEncerrada,
    },
    Erro {
        codigo: Codigo,
        texto: &'static str,
    },
}

impl From<Codigo> for Saida {
    fn from(codigo: Codigo) -> Self {
        Saida::Erro { codigo, texto: codigo.texto() }
    }
}
