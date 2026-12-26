use std::net::SocketAddr;

use mare_cega::rede::{VERSAO, rotas};

/// Endereço de escuta (`MARE_ESCUTA`) e sites que podem conectar (`MARE_ORIGENS`, separados por vírgula).
fn ajuste(nome: &str, padrao: &str) -> String {
    std::env::var(nome).unwrap_or_else(|_| padrao.into())
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> std::io::Result<()> {
    // O deploy confere a versão do binário antes de pô-lo no ar.
    if std::env::args().nth(1).as_deref() == Some("versao") {
        println!("{VERSAO}");
        return Ok(());
    }

    let escuta = ajuste("MARE_ESCUTA", "127.0.0.1:5110");
    let origens = ajuste("MARE_ORIGENS", "http://localhost:5173,http://localhost:4173");
    let origens = origens.split(',').map(|o| o.trim().to_owned()).filter(|o| !o.is_empty()).collect();

    let porta = tokio::net::TcpListener::bind(&escuta).await?;
    println!("Maré Cega em {escuta}");
    axum::serve(porta, rotas(origens).into_make_service_with_connect_info::<SocketAddr>()).await
}
