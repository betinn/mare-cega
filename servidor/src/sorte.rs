//! Sorteios. Em produção vêm do sistema, para ninguém prever o Farol ou a frota da Maré.
//! Nos testes, de uma semente fixa.

pub struct Sorte(Option<u64>);

impl Sorte {
    pub fn do_sistema() -> Self {
        Self(None)
    }

    pub fn com_semente(semente: u64) -> Self {
        Self(Some(semente))
    }

    fn proximo(&mut self) -> u64 {
        match &mut self.0 {
            None => getrandom::u64().expect("o sistema não deu números aleatórios"),
            // splitmix64
            Some(s) => {
                *s = s.wrapping_add(0x9e37_79b9_7f4a_7c15);
                let mut z = *s;
                z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
                z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
                z ^ (z >> 31)
            }
        }
    }

    /// Inteiro de 0 a `n - 1`. `n` é sempre pequeno: o desvio do resto não importa.
    pub fn ate(&mut self, n: usize) -> usize {
        (self.proximo() % n.max(1) as u64) as usize
    }

    /// De 0 (inclusive) a 1 (exclusive).
    pub fn fracao(&mut self) -> f64 {
        (self.proximo() >> 11) as f64 / (1u64 << 53) as f64
    }

    /// Sorteio em sino, com média 0 e desvio 1.
    pub fn sino(&mut self) -> f64 {
        let raio = (-2.0 * (1.0 - self.fracao()).ln()).sqrt();
        raio * (std::f64::consts::TAU * self.fracao()).cos()
    }

    /// Verdadeiro em `pct` por cento das vezes.
    pub fn chance(&mut self, pct: usize) -> bool {
        self.ate(100) < pct
    }

    pub fn escolhe<T: Copy>(&mut self, lista: &[T]) -> Option<T> {
        (!lista.is_empty()).then(|| lista[self.ate(lista.len())])
    }

    pub fn embaralha<T>(&mut self, lista: &mut [T]) {
        for k in (1..lista.len()).rev() {
            lista.swap(k, self.ate(k + 1));
        }
    }
}
