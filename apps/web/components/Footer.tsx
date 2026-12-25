import Link from "next/link";

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <div className="eyebrow">Bússola</div>
            <p className="footer-note" style={{ marginTop: 8, maxWidth: 430 }}>
              Plataforma de estudo de investimentos com dados públicos oficiais da CVM, B3, Banco Central e Tesouro Transparente.
              Cada número mostra fonte, data-base e versão. Nenhum dado é estimado ou preenchido quando a fonte não existe: vira <span className="na">N/A</span> com motivo.
            </p>
          </div>
          <div>
            <h4>Explorar</h4>
            <Link href="/screener">Screener fundamentalista</Link>
            <Link href="/comparar">Comparar até 5 ativos</Link>
            <Link href="/carteira">Carteira e importação CSV</Link>
            <Link href="/watchlist">Watchlist e alertas</Link>
          </div>
          <div>
            <h4>Transparência</h4>
            <Link href="/como-calculamos">Como calculamos</Link>
            <Link href="/status">Status dos ETLs e frescor</Link>
            <a href="https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/" target="_blank" rel="noreferrer">CVM — DFP (dados abertos)</a>
            <a href="https://www.tesourotransparente.gov.br/" target="_blank" rel="noreferrer">Tesouro Transparente</a>
          </div>
        </div>
        <div className="footer-bottom">
          <span>Ferramenta de estudo; não é recomendação de investimento. Dados podem conter atrasos e erros de terceiros.</span>
          <span>v1.0.0 · método 1.0.0 · dados públicos, uso pessoal</span>
        </div>
      </div>
    </footer>
  );
}
