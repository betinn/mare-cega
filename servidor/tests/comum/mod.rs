//! Frotas conhecidas e um condutor de partida que guarda o que cada lado recebeu.

#![allow(dead_code)]

use mare_cega::canhao;
use mare_cega::partida::{Lado, Partida};
use mare_cega::protocolo::{Codigo, Jogada, Nivel, Saida};
use mare_cega::regras::{Carta, Navio, Posto};
use mare_cega::sorte::Sorte;
use serde_json::{Value, json};

pub const A: Lado = 0;
pub const B: Lado = 1;

pub fn posto(navio: Navio, casa: u8, horiz: bool) -> Posto {
    Posto { navio, casa, horiz }
}

/// Todos deitados, nas linhas 1, 3, 5, 7 e 9: galeão 0-4, fragata 20-23,
/// corveta 40-42, escuna 60-62 e bote 80-81.
pub fn frota_a() -> Vec<Posto> {
    vec![
        posto(Navio::Galeao, 0, true),
        posto(Navio::Fragata, 20, true),
        posto(Navio::Corveta, 40, true),
        posto(Navio::Escuna, 60, true),
        posto(Navio::Bote, 80, true),
    ]
}

/// Igual à `frota_a`, com o bote em 88-89.
pub fn frota_b() -> Vec<Posto> {
    let mut frota = frota_a();
    frota[4] = posto(Navio::Bote, 88, true);
    frota
}

/// Casas ocupadas por um posto, contadas à parte do servidor.
pub fn casas_de(p: &Posto) -> Vec<u8> {
    let n = match p.navio {
        Navio::Galeao => 5,
        Navio::Fragata => 4,
        Navio::Corveta | Navio::Escuna => 3,
        Navio::Bote => 2,
    };
    (0..n).map(|k| p.casa + k * if p.horiz { 1 } else { 10 }).collect()
}

pub fn navio_em(frota: &[Posto], casa: u8) -> Option<Posto> {
    frota.iter().copied().find(|p| casas_de(p).contains(&casa))
}

/// Casas a até um passo (com diagonal) da casa, ela inclusive.
pub fn vizinhas(casa: u8) -> Vec<u8> {
    let (l, c) = (i16::from(casa / 10), i16::from(casa % 10));
    (0..100u8).filter(|&v| (i16::from(v / 10) - l).abs() <= 1 && (i16::from(v % 10) - c).abs() <= 1).collect()
}

/// Braços da cruz: as vizinhas pelos lados.
pub fn cruz(casa: u8) -> Vec<u8> {
    vizinhas(casa).into_iter().filter(|&v| v != casa && (v / 10 == casa / 10 || v % 10 == casa % 10)).collect()
}

/// JSON da mensagem, com as listas `casas` em ordem: o documento não fixa a ordem delas.
pub fn como_json(saida: &Saida) -> Value {
    let mut v = serde_json::to_value(saida).expect("serializa");
    ordena_casas(&mut v);
    v
}

fn ordena_casas(v: &mut Value) {
    match v {
        Value::Object(o) => {
            for (nome, valor) in o.iter_mut() {
                if nome == "casas"
                    && let Value::Array(l) = valor
                {
                    l.sort_by_key(Value::as_u64);
                }
                ordena_casas(valor);
            }
        }
        Value::Array(l) => l.iter_mut().for_each(ordena_casas),
        _ => {}
    }
}

pub struct Mesa {
    pub p: Partida,
    pub frotas: [Vec<Posto>; 2],
    pub msgs: [Vec<Saida>; 2],
    pub json: [Vec<Value>; 2],
    /// Todas as esperas cumpridas, na ordem.
    pub esperas: Vec<u32>,
    lido: [usize; 2],
}

impl Mesa {
    /// Lado A começa. A primeira `vez` já fica marcada como lida.
    pub fn com(frotas: [Vec<Posto>; 2], maos: [&[Carta]; 2], semente: u64, prazo: Option<u32>) -> Self {
        let prontos = [(frotas[0].clone(), maos[0].to_vec()), (frotas[1].clone(), maos[1].to_vec())];
        let mut mesa = Self::abre(Partida::nova(prontos, A, prazo, Sorte::com_semente(semente)), frotas);
        mesa.limpa();
        mesa
    }

    /// Abre a primeira vez de uma partida já montada, sem marcar nada como lido.
    pub fn abre(mut p: Partida, frotas: [Vec<Posto>; 2]) -> Self {
        p.comeca();
        let mut mesa =
            Self { p, frotas, msgs: Default::default(), json: Default::default(), esperas: Vec::new(), lido: [0; 2] };
        mesa.colhe();
        mesa
    }

    pub fn nova(mao_a: &[Carta], mao_b: &[Carta]) -> Self {
        Self::com([frota_a(), frota_a()], [mao_a, mao_b], 7, None)
    }

    /// Sala de canhão com o vento do nível. Lado A começa.
    pub fn canhao(nivel: Nivel, mao_a: &[Carta], mao_b: &[Carta], semente: u64) -> Self {
        let frotas = [frota_a(), frota_a()];
        let prontos = [(frotas[0].clone(), mao_a.to_vec()), (frotas[1].clone(), mao_b.to_vec())];
        let p = Partida::nova(prontos, A, None, Sorte::com_semente(semente)).com_canhao(nivel);
        let mut mesa = Self::abre(p, frotas);
        mesa.limpa();
        mesa
    }

    pub fn dispara(&mut self, de: Lado, giro: f32, forca: f32) -> Result<(), Codigo> {
        let r = self.p.dispara(de, giro, forca);
        self.colhe();
        r
    }

    /// O vento da última `vez`.
    pub fn vento(&self, lado: Lado) -> (f64, f64) {
        let vento = &self.ultima(lado, "vez")["vento"];
        (vento["x"].as_f64().expect("vento.x"), vento["z"].as_f64().expect("vento.z"))
    }

    /// Mira o canhão na casa, descontando o vento, e dispara sem esperar a bala cair.
    pub fn aponta_e_dispara(&mut self, de: Lado, casa: u8) {
        let (x, z) = canhao::centro(casa);
        let (giro, forca) = canhao::mira(x, z, self.vento(de));
        self.dispara(de, giro, forca).unwrap_or_else(|e| panic!("disparar em {casa}: {e:?}"));
    }

    /// Dispara na casa e anda até a próxima vez. Devolve o `tiro` como o lado o recebeu.
    pub fn canhonada(&mut self, de: Lado, casa: u8) -> Value {
        self.aponta_e_dispara(de, casa);
        self.roda();
        self.ultima(de, "tiro")
    }

    /// Dispara para fora do mar e anda até a próxima vez.
    pub fn bala_fora(&mut self, de: Lado) {
        self.dispara(de, 0.74, 0.0).expect("disparar para fora");
        self.roda();
    }

    pub fn colhe(&mut self) {
        for (lado, saida) in std::mem::take(&mut self.p.saidas) {
            self.json[lado].push(como_json(&saida));
            self.msgs[lado].push(saida);
        }
    }

    pub fn atira(&mut self, de: Lado, casa: u8) -> Result<(), Codigo> {
        let r = self.p.atira(de, casa);
        self.colhe();
        r
    }

    pub fn joga(&mut self, de: Lado, jogada: &Jogada) -> Result<(), Codigo> {
        let r = self.p.joga(de, jogada);
        self.colhe();
        r
    }

    pub fn defende(&mut self, de: Lado, tiro: u32) -> Result<(), Codigo> {
        let r = self.p.defende(de, tiro);
        self.colhe();
        r
    }

    /// Cumpre uma espera. Falso se a partida aguarda alguém ou acabou.
    pub fn avanca(&mut self) -> bool {
        let Some(ms) = self.p.espera() else { return false };
        self.esperas.push(ms);
        self.p.avanca();
        self.colhe();
        true
    }

    /// Anda até a próxima vez (ou o fim).
    pub fn roda(&mut self) {
        let mut voltas = 0;
        while self.avanca() {
            voltas += 1;
            assert!(voltas < 50, "a partida não chega a uma vez");
        }
    }

    /// Atira e anda até a próxima vez.
    pub fn tiro(&mut self, de: Lado, casa: u8) {
        self.atira(de, casa).unwrap_or_else(|e| panic!("atirar em {casa}: {e:?}"));
        self.roda();
    }

    /// Joga a carta e anda até a próxima vez.
    pub fn carta(&mut self, de: Lado, jogada: Jogada) {
        self.joga(de, &jogada).unwrap_or_else(|e| panic!("jogar {jogada:?}: {e:?}"));
        self.roda();
    }

    /// Número do último voo anunciado.
    pub fn voo(&self) -> u32 {
        let numero = self.msgs[A].iter().rev().find_map(|m| match m {
            Saida::Voo { tiro, .. } => Some(*tiro),
            _ => None,
        });
        numero.expect("nenhum voo")
    }

    /// Água ainda livre no mar do rival de `de`, da última casa para a primeira.
    pub fn agua(&self, de: Lado, evita: &[u8]) -> u8 {
        let atiradas: Vec<u8> = self.p.retrato(de).mar_rival.iter().map(|c| c.casa).collect();
        let livre =
            |c: &u8| !atiradas.contains(c) && !evita.contains(c) && navio_em(&self.frotas[1 - de], *c).is_none();
        (0..100).rev().find(livre).expect("sem água livre")
    }

    /// Quem tem a vez atira na água até ela passar.
    pub fn passa_evitando(&mut self, evita: &[u8]) {
        let de = self.p.vez().expect("ninguém tem a vez");
        while self.p.vez() == Some(de) {
            let casa = self.agua(de, evita);
            self.tiro(de, casa);
        }
    }

    pub fn passa(&mut self) {
        self.passa_evitando(&[]);
    }

    /// Marca tudo como lido.
    pub fn limpa(&mut self) {
        self.lido = [self.json[0].len(), self.json[1].len()];
    }

    /// O que o lado recebeu desde a última leitura.
    pub fn novas(&mut self, lado: Lado) -> Vec<Value> {
        let novas = self.json[lado][self.lido[lado]..].to_vec();
        self.lido[lado] = self.json[lado].len();
        novas
    }

    pub fn de_tipo(&self, lado: Lado, t: &str) -> Vec<Value> {
        self.json[lado].iter().filter(|m| m["t"] == t).cloned().collect()
    }

    pub fn ultima(&self, lado: Lado, t: &str) -> Value {
        self.de_tipo(lado, t).pop().unwrap_or_else(|| panic!("lado {lado} não recebeu {t}"))
    }

    /// Marca da casa no mar do rival, como o lado a vê no retrato.
    pub fn no_mar_rival(&self, lado: Lado, casa: u8) -> Option<String> {
        marca_em(&self.retrato(lado)["mar_rival"], casa)
    }

    pub fn no_seu_mar(&self, lado: Lado, casa: u8) -> Option<String> {
        marca_em(&self.retrato(lado)["seu_mar"], casa)
    }

    pub fn retrato(&self, lado: Lado) -> Value {
        let mut v = serde_json::to_value(self.p.retrato(lado)).expect("serializa");
        ordena_casas(&mut v);
        v
    }
}

fn marca_em(lista: &Value, casa: u8) -> Option<String> {
    let achada = lista.as_array().expect("lista").iter().find(|c| c["casa"] == json!(casa))?;
    Some(achada["marca"].as_str().expect("marca").to_owned())
}

// ── Mensagens esperadas, como o documento as descreve ──────────────

pub fn voo(tiro: u32, quem: &str, casa: u8, ms: u32) -> Value {
    json!({"t": "voo", "tiro": tiro, "quem": quem, "casa": casa, "ms": ms})
}

/// `tiro` sem navio nem posto.
pub fn caiu(tiro: u32, quem: &str, casa: u8, resultado: &str, ms: u32) -> Value {
    json!({"t": "tiro", "tiro": tiro, "quem": quem, "casa": casa, "resultado": resultado,
           "navio": null, "posto": null, "ms": ms})
}

/// `vez` de um turno recém-aberto; mude o que for diferente com `com`.
pub fn vez(quem: &str, rodada: u32) -> Value {
    json!({"t": "vez", "quem": quem, "tiros": 1, "arpao": 0, "carta_jogada": false,
           "suas_travadas": 0, "rival_travadas": 0, "sua_nevoa": 0, "rival_nevoa": 0,
           "rodada": rodada, "prazo_ms": null, "motivo": null})
}

pub fn com(mut v: Value, campos: &[(&str, Value)]) -> Value {
    for (nome, valor) in campos {
        assert!(v.get(*nome).is_some(), "campo {nome} não existe");
        v[*nome] = valor.clone();
    }
    v
}

pub fn jogou(quem: &str, carta: &str) -> Value {
    json!({"t": "carta", "quem": quem, "carta": carta, "ms": 1100})
}
