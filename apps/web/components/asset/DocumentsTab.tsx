import type { AssetData } from "@/lib/queries";
import { fmtDate } from "@/lib/format";

export default function DocumentsTab({ data }: { data: AssetData }) {
  const { ticker, history } = data;
  const docs = history
    .map((h) => ({
      ano: Number(String(h.dt_refer).slice(0, 4)),
      dt_refer: String(h.dt_refer),
      versao: Number(h.versao),
      dt_receb: h.dt_receb ? String(h.dt_receb) : null,
      tipo_plano: h.tipo_plano,
      zip: `https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_${Number(String(h.dt_refer).slice(0, 4))}.zip`,
    }))
    .sort((a, b) => b.ano - a.ano);
  const latest = docs[0];

  return (
    <div className="stack">
      <div className="grid grid-2" style={{ alignItems: "start" }}>
        <section className="panel">
          <div className="panel-head">
            <div>
              <div className="eyebrow">Procedência</div>
              <h3 className="panel-title">Identificação e fontes utilizadas</h3>
            </div>
          </div>
          <div className="panel-body">
            <table className="data plain compact">
              <tbody>
                <tr><th scope="row">Ticker</th><td><span className="tick">{ticker.symbol}</span> · {ticker.tipo ?? "tipo N/A"} {ticker.especificacao ? `(${ticker.especificacao})` : ""}</td></tr>
                <tr><th scope="row">Empresa</th><td>{ticker.company_name ?? ticker.ticker_name ?? "N/A"}</td></tr>
                <tr><th scope="row">CNPJ</th><td className="mono">{ticker.company_cnpj ? ticker.company_cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : "N/A (FII/ETF sem companhia no FCA)"}</td></tr>
                <tr><th scope="row">Código CVM</th><td>{ticker.cd_cvm ?? "N/A"}</td></tr>
                <tr><th scope="row">Setor (CVM/FCA)</th><td>{ticker.setor_cvm ?? "N/A"} <span className="muted">→ agrupado em “{ticker.setor}”</span></td></tr>
                <tr><th scope="row">ISIN</th><td className="mono">{ticker.isin ?? "N/A"}</td></tr>
                <tr><th scope="row">Situação</th><td>{ticker.situacao ?? "N/A"}</td></tr>
                <tr><th scope="row">Primeiro / último pregão na base</th><td>{fmtDate(ticker.first_date)} – {fmtDate(ticker.last_date)}</td></tr>
              </tbody>
            </table>
            <p className="tiny muted mt-2">
              O vínculo ticker → CNPJ vem do FCA (CVM), campo Código de Negociação. FIIs e ETFs não têm DFP de companhia aberta e permanecem sem fundamentos.
            </p>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <div className="eyebrow">Rastreabilidade</div>
              <h3 className="panel-title">Fontes e periodicidade</h3>
            </div>
          </div>
          <div className="panel-body stack-sm">
            {[
              ["Cotações", "B3 COTAHIST anual (preços e volumes; preços brutos e ajustados por eventos quando disponíveis).", "https://bvmf.bmfbovespa.com.br/InstDados/SerHist/"],
              ["DFP / fundamentos", "CVM dados abertos — DFP consolidadas (DRE, BPA, BPP, DFC_MI, DVA) e composição de capital.", "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/"],
              ["Setor e cadastro", "CVM FCA — formulário cadastral (Setor de Atividade e valores mobiliários negociados).", "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/FCA/DADOS/"],
              ["Proventos por evento", "brapi.dev (opcional, requer BRAPI_TOKEN gratuito). Sem token: DY aproximado pela DFC (CVM) e sem marcadores por evento.", "https://brapi.dev"],
              ["Short interest / aluguel", "B3 BDI — BTBLendingOpenPosition, janela de 21 dias.", "https://arquivos.b3.com.br/bdi"],
              ["Insiders", "CVM VLMO — negociações de administradores e controladores.", "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/VLMO/DADOS/"],
              ["Macro", "BCB SGS (Selic 11, CDI 12, IPCA 433, PTAX 1) e Tesouro Transparente (taxas NTN-B).", "https://dadosabertos.bcb.gov.br"],
              ["Carteiras de índices", "B3 indexProxy/indexCall/GetPortfolioDay (IBOV, IBXX, SMLL, IDIV, IFIX, IFIL) — usadas só como proxy de variação, não como nível oficial.", "https://sistemaswebb3-listados.b3.com.br"],
            ].map(([title, desc, url]) => (
              <div key={title} className="card-soft">
                <div className="bold small">{title}</div>
                <div className="small muted">{desc}</div>
                <a className="tiny accent" href={url} target="_blank" rel="noreferrer">{url}</a>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <div className="eyebrow">Documentos</div>
            <h3 className="panel-title">DFP utilizadas nos cálculos {latest ? `· exercício mais recente ${latest.ano} · versão ${latest.versao} · recebida em ${fmtDate(latest.dt_receb)}` : ""}</h3>
          </div>
          <a className="btn btn-sm" href="https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/" target="_blank" rel="noreferrer">Abrir diretório oficial da CVM</a>
        </div>
        <div className="panel-body">
          {docs.length === 0 ? (
            <div className="empty-state">
              <h3>Sem DFP vinculada a este ativo</h3>
              <p>FIIs e ETFs não enviam DFP de companhia aberta; para esses ativos os fundamentos ficam <span className="na">N/A</span>. Consulte os informes próprios no portal de dados abertos da CVM.</p>
              <a className="btn btn-sm" href="https://dados.cvm.gov.br/dados/FII/DOC/INF_MENSAL/DADOS/" target="_blank" rel="noreferrer">Informes mensais de FII (CVM)</a>
            </div>
          ) : (
            <div className="table-wrap" tabIndex={0}>
              <table className="data">
                <thead>
                  <tr>
                    <th scope="col">Exercício</th><th scope="col">Data-base</th><th scope="col">Versão</th><th scope="col">Recebida em (DT_RECEB)</th><th scope="col">Plano contábil</th><th scope="col">Arquivo oficial</th>
                  </tr>
                </thead>
                <tbody>
                  {docs.map((d) => (
                    <tr key={`${d.ano}-${d.versao}`}>
                      <td className="bold">{d.ano}</td>
                      <td>{fmtDate(d.dt_refer)}</td>
                      <td className="num">{d.versao}</td>
                      <td>{fmtDate(d.dt_receb)}</td>
                      <td>{d.tipo_plano === "financeira" ? "Financeira (banco/seguro)" : "Geral"}</td>
                      <td><a className="accent small" href={d.zip} target="_blank" rel="noreferrer">dfp_cia_aberta_{d.ano}.zip</a></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="tiny muted mt-2">
            A coluna “Recebida em” vem de <code>DT_RECEB</code> do índice da DFP e permite leitura point-in-time. O ETL usa apenas demonstrações consolidadas (<code>GRUPO_DFP = DF Consolidado</code>) e <code>ORDEM_EXERC = ÚLTIMO</code>.
            O SHA-256 de cada arquivo-fonte fica registrado na tabela <code>source_files</code>. Consulte a <a href="/como-calculamos" className="accent">metodologia completa</a>.
          </p>
        </div>
      </section>
    </div>
  );
}
