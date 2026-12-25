import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Como calculamos" };

const TOC = [
  ["fontes", "Fontes e versionamento"],
  ["fundamentos", "Fundamentos canônicos"],
  ["indicadores", "Indicadores fundamentalistas"],
  ["qualidade", "Qualidade e red flags"],
  ["valuation", "Valuation em faixa"],
  ["defensivos", "Critérios defensivos de Graham"],
  ["proventos", "Proventos"],
  ["tecnica", "Análise técnica"],
  ["fluxo", "Fluxo e aluguel"],
  ["carteira", "Carteira, comparador e alertas"],
  ["limitacoes", "Limitações e o que é N/A"],
  ["changelog", "Changelog e versão"],
];

export default function ComoCalculamosPage() {
  return (
    <div className="container">
      <div className="page-head">
        <div>
          <div className="eyebrow">Metodologia · método v1.0.0 · aplicação v1.0.0</div>
          <h1 className="section-title" style={{ fontSize: "clamp(1.8rem, 3.2vw, 2.5rem)" }}>Como calculamos — e quando preferimos dizer N/A</h1>
          <p>
            Esta página espelha as fórmulas, premissas, fontes e limitações implementadas no ETL. A regra que vem antes de todas: <b>nenhum dado é inventado, estimado ou preenchido quando a fonte pública não existe</b>. Sem dado, o valor é <span className="na">N/A</span> com motivo. Nenhuma métrica é sinal de compra ou venda, e nenhum modelo produz um “preço justo” único.
          </p>
          <nav className="toc" aria-label="Índice da metodologia">
            {TOC.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
          </nav>
        </div>
      </div>

      <article className="prose">
        <div className="callout"><b>Resumo em uma frase:</b> a Bússola lê arquivos e APIs públicos oficiais (CVM, B3, BCB, Tesouro Transparente), calcula snapshots versionados no ETL Python e serve apenas leituras do banco no Next.js. O navegador nunca consulta fonte externa nem calcula valuation oficial; os únicos cálculos no cliente são visualizações (overlays/panéis técnicos a partir das cotações) e simuladores de premissa explicitamente rotulados.</div>

        <h2 id="fontes">1. Fontes, datas e versionamento</h2>
        <p>Todas as execuções de ETL são registradas em <code>etl_runs</code> (job, início, fim, status, linhas, erro) e cada arquivo baixado é salvo em <code>data/raw/&lt;fonte&gt;/&lt;AAAA-MM-DD&gt;/</code> com SHA-256 em <code>source_files</code>. Os jobs são idempotentes (upserts por chave natural) e uma falha não derruba os demais. O fuso operacional é <strong>America/Sao_Paulo</strong>.</p>
        <table>
          <thead><tr><th>Camada</th><th>Fonte oficial</th><th>Observação</th></tr></thead>
          <tbody>
            <tr><td>Preços, volumes, ISIN</td><td>B3 — COTAHIST anual (arquivo de 245 bytes, latin-1)</td><td>Preços brutos; <code>close_adj</code> retroajustado quando há eventos por ação (brapi).</td></tr>
            <tr><td>Fundamentos</td><td>CVM DFP — demonstrações financeiras padronizadas consolidadas</td><td>DRE, BPA, BPP, DFC_MI e DVA; <code>ORDEM_EXERC = ÚLTIMO</code>; <code>DT_RECEB</code> e <code>VERSAO</code> preservados.</td></tr>
            <tr><td>Cadastro e setor</td><td>CVM FCA — setor de atividade e valores mobiliários negociados</td><td>Vínculo ticker → CNPJ pelo código de negociação; setor = <code>Setor_Atividade</code>.</td></tr>
            <tr><td>Composição de capital</td><td>CVM DFP — <code>composicao_capital</code></td><td>Ações ON, PN, total e tesouraria; normalização de milhares documentada abaixo.</td></tr>
            <tr><td>Macro</td><td>BCB SGS (11 Selic, 12 CDI, 433 IPCA, 1 PTAX) e Tesouro Transparente (NTN-B)</td><td>Selic/CDI anualizados por 252 dias úteis; IPCA 12m composto; NTN-B real usada como Rf e Y.</td></tr>
            <tr><td>Aluguel</td><td>B3 BDI — <code>BTBLendingOpenPosition</code></td><td>Últimos dias úteis disponíveis; soma das posições em aberto por ativo, excluindo a linha “Total”.</td></tr>
            <tr><td>Insiders</td><td>CVM VLMO — negociações de administradores/controladores</td><td>Última versão por (CNPJ, data de referência); compras e vendas à vista/termo.</td></tr>
            <tr><td>Carteiras de índices</td><td>B3 <code>indexProxy/indexCall/GetPortfolioDay</code></td><td>IBOV, IBXX, SMLL, IDIV, IFIX, IFIL. Usadas para proxy de variação, não como nível oficial.</td></tr>
            <tr><td>Proventos por evento (opcional)</td><td>brapi.dev com <code>BRAPI_TOKEN</code> gratuito</td><td>Sem token, não há eventos por ação; DY fica aproximado pela DFC e a conciliação fica indisponível.</td></tr>
          </tbody>
        </table>
        <p><b>Point-in-time:</b> cada snapshot fundamentalista guarda o exercício (<code>dt_refer</code>), a versão da DFP e a data de recebimento (<code>DT_RECEB</code>). A UI mostra “DFP 2025 · v1 · recebida em dd/mm/aaaa”. Em caso de reapresentação, o <code>compute</code> usa a maior versão de cada exercício; a página de Documentos lista todas as versões carregadas.</p>

        <h2 id="fundamentos">2. Fundamentos canônicos — DFP consolidada</h2>
        <p>Só usamos demonstrações <strong>consolidadas</strong> (<code>GRUPO_DFP = DF Consolidado</code>, arquivos <code>*_con_*</code>) e <code>ORDEM_EXERC = ÚLTIMO</code>. Valores com <code>ESCALA_MOEDA = MIL</code> são multiplicados por 1.000; <code>VL_CONTA</code> com módulo acima de 10<sup>15</sup> vai para quarentena e não é usado. Os planos contábeis são detectados pelas contas do DRE/BPP:</p>
        <ul>
          <li><b>Geral (não financeiras):</b> Receita <code>3.01</code>; Custo <code>3.02</code>; Lucro bruto <code>3.03</code>; EBIT <code>3.05</code>; Resultado financeiro <code>3.06</code>; Despesa financeira nas linhas <code>3.06.02</code> com descrição “Despesas Financeiras”; EBT <code>3.07</code>; IR/CSLL <code>3.08</code>; Lucro líquido <code>3.11</code>; Lucro atribuível ao controlador <code>3.11.01</code> (se ausente, <code>3.11</code>).</li>
          <li><b>Financeira (bancos/seguros):</b> receitas e despesas de intermediação financeira (<code>3.01</code>/<code>3.02</code>) não são comparáveis a receita/custo de uma empresa comercial. EBIT, EBITDA, margens, ROIC, EV/EBITDA, dívida líquida e DCF FCFF ficam <b>N/A por não se aplicar</b>. EBT, IR/CSLL, lucro e PL continuam sendo usados. O PL é localizado pela descrição “Patrimônio Líquido Consolidado” (varia entre <code>2.07</code>, <code>2.08</code> etc.; <code>2.03</code> pode ser provisão em plano bancário).</li>
        </ul>
        <span className="formula">LPA = lucro atribuível ao controlador ÷ ações totais (total − tesouraria) &nbsp;·&nbsp; VPA = (PL consolidado − participação de não controladores) ÷ ações totais</span>
        <p><b>Ações:</b> usamos a composição de capital da DFP (total integralizado menos tesouraria). Algumas companhias informam a composição em <em>milhares</em> de ações (ex.: VALE3, ITUB4). Quando o VPA ou |LPA| resultante seria absurdo (VPA &gt; R$ 5.000 ou |LPA| &gt; R$ 500 por ação), multiplicamos a quantidade por 1.000 e registramos a normalização; sem esse sinal, o valor é usado como reportado. Não usamos o campo “Lucro por Ação” das DREs, que vem zero em muitas empresas.</p>
        <span className="formula">EBITDA = EBIT + D&amp;A &nbsp;(D&amp;A = linhas de “Depreciação” da DFC_MI; fallback DVA)<br />Dívida bruta = 2.01.04 + 2.02.01 + debêntures fora desses grupos &nbsp;·&nbsp; Dívida líquida = dívida bruta − caixa (linhas “Caixa e Equivalentes”)<br />FCO = 6.01 da DFC_MI &nbsp;·&nbsp; Capex = |linhas (Aquisição|Adições|Compra).*Imobilizado/Intangível e “Imobilizado”/“Intangível” isolados na DFC_MI (6.02)| &nbsp;·&nbsp; FCL = FCO − |Capex|<br />Dividendos + JCP pagos = linhas de pagamento de dividendos/JCP na DFC_MI (6.03), excluindo recebimentos, aquisições e recompra</span>
        <p><b>TTM e trimestral:</b> a v1 usa apenas o último exercício anual (DFP). Não há ITR carregada nesta base, então não calculamos TTM nem exibimos números trimestrais; a aba Fundamentos mostra um estado vazio explicando isso. A conciliação de proventos por evento só aparece quando <code>BRAPI_TOKEN</code> está configurado.</p>

        <h2 id="indicadores">3. Indicadores fundamentalistas e estatística setorial</h2>
        <p>Todos os indicadores usam o último fechamento disponível do ativo (COTAHIST) e o último exercício anual da companhia. O valor de mercado usa ações totais líquidas de tesouraria. Quando o denominador é nulo, negativo ou ausente, o indicador vira <span className="na">N/A</span> com motivo registrado em <code>indicators_fundamentais.motivos</code>.</p>
        <table>
          <thead><tr><th>Indicador</th><th>Fórmula</th><th>Regra de N/A</th></tr></thead>
          <tbody>
            <tr><td>P/L</td><td>Market cap ÷ lucro atribuível ao controlador</td><td>Lucro ≤ 0 ou dados ausentes.</td></tr>
            <tr><td>P/VP</td><td>Market cap ÷ patrimônio líquido atribuível ao controlador</td><td>PL ≤ 0 ou ausente.</td></tr>
            <tr><td>DY 12m</td><td>Σ proventos por ação com data-ex em 12m ÷ preço <em>ou</em> (dividendos+JCP pagos ÷ ações) ÷ preço</td><td>Sem eventos por ação (brapi), usa a DFC e marca <b>“aproximado”</b>. Sem preço/proventos, N/A.</td></tr>
            <tr><td>Payout</td><td>(Dividendos + JCP pagos) ÷ lucro líquido do exercício</td><td>Lucro ≤ 0 → N/A com status “prejuízo”; sem linha de pagamento → N/A.</td></tr>
            <tr><td>ROE</td><td>Lucro líquido ÷ PL médio ((PL<sub>t</sub> + PL<sub>t−1</sub>) ÷ 2)</td><td>PL médio ≤ 0 ou ausente. Sem ano anterior, usa PL<sub>t</sub>.</td></tr>
            <tr><td>ROA</td><td>Lucro líquido ÷ ativo total médio</td><td>Ativo ausente/≤ 0.</td></tr>
            <tr><td>ROIC</td><td>EBIT × (1 − t<sub>ef</sub>) ÷ (dívida bruta + PL − caixa)</td><td>N/A para financeiras; capital investido ≤ 0. t<sub>ef</sub> = |IR+CSLL| ÷ EBT, limitada a 0–50%; se EBT ≤ 0, premissa de 34%.</td></tr>
            <tr><td>Margens bruta, EBIT e líquida</td><td>Lucro bruto, EBIT ou lucro líquido ÷ receita líquida</td><td>N/A para financeiras; receita ≤ 0.</td></tr>
            <tr><td>EV/EBITDA e EV/EBIT</td><td>(Market cap + dívida líquida) ÷ EBITDA ou EBIT</td><td>N/A para financeiras; EBITDA/EBIT ≤ 0.</td></tr>
            <tr><td>Dívida líquida/EBITDA</td><td>Dívida líquida ÷ EBITDA</td><td>N/A para financeiras; EBITDA ≤ 0.</td></tr>
            <tr><td>Cobertura de juros</td><td>EBIT ÷ despesa financeira</td><td>N/A para financeiras; despesa ≤ 0.</td></tr>
            <tr><td>Liquidez corrente</td><td>Ativo circulante ÷ passivo circulante</td><td>N/A para financeiras (plano sem circulante).</td></tr>
          </tbody>
        </table>
        <p><b>Mediana e percentil do setor:</b> agrupamos pelo setor do FCA/CVM. A mediana e o percentil só aparecem com <b>pelo menos 3 empresas</b> com valor válido no setor. Percentil = (nº de valores menores + 0,5 × nº de iguais) ÷ n × 100. Setor ausente vira “Não classificado” e não exibe mediana. A mediana é estatística descritiva do grupo, não um alvo.</p>

        <h2 id="qualidade">4. Qualidade contábil e sinais de alerta</h2>
        <p>Os modelos abaixo são calculados para <strong>empresas não financeiras</strong> com dois exercícios consecutivos (DFP t e t−1). Para bancos e seguros ficam N/A. Os critérios e valores ficam em <code>indicadores_fundamentais.qualidade_detalhe</code>.</p>
        <h3>Piotroski F-Score (0–9)</h3>
        <p>Um ponto por critério: ROA &gt; 0; FCO &gt; 0; ΔROA &gt; 0; FCO/Ativo &gt; ROA; Δ(dívida de longo prazo/Ativo) &lt; 0; Δ liquidez corrente &gt; 0; sem emissão de ações (ações<sub>t</sub> ≤ 1,01 × ações<sub>t−1</sub>); Δ margem bruta &gt; 0; Δ giro do ativo &gt; 0. Se faltar qualquer insumo dos dois anos, o F-Score é N/A (não preenchemos critérios faltantes com zero).</p>
        <h3>Beneish M-Score</h3>
        <span className="formula">M = −4,84 + 0,920·DSRI + 0,528·GMI + 0,404·AQI + 0,892·SGI + 0,115·DEPI − 0,172·SGAI + 4,679·TATA − 0,327·LVGI</span>
        <p>DSRI = (contas a receber ÷ receita)<sub>t</sub> ÷ (idem)<sub>t−1</sub>; GMI = margem bruta<sub>t−1</sub> ÷ margem bruta<sub>t</sub>; AQI = [1 − (ativo circulante + imobilizado) ÷ ativo]<sub>t−1</sub> ÷ (idem)<sub>t</sub>; SGI = receita<sub>t</sub> ÷ receita<sub>t−1</sub>; DEPI = (D&amp;A ÷ ativo)<sub>t−1</sub> ÷ (D&amp;A ÷ ativo)<sub>t</sub>; SGAI = (VGA ÷ receita)<sub>t</sub> ÷ (idem)<sub>t−1</sub>; TATA = (lucro líquido − FCO) ÷ ativo<sub>t</sub>; LVGI = [(passivo total − PL) ÷ ativo]<sub>t</sub> ÷ (idem)<sub>t−1</sub>. Acima de −1,78 sinalizamos “suspeito”; −2,22 é a referência conservadora. É um filtro estatístico, não prova de fraude.</p>
        <h3>Accruals (Sloan)</h3>
        <span className="formula">Accruals = (lucro líquido − FCO) ÷ ativo total médio</span>
        <p>Acima de 10% do ativo médio é sinalizado como alerta. Só para não financeiras.</p>
        <h3>Altman Z-Score</h3>
        <span className="formula">Z = 1,2·X1 + 1,4·X2 + 3,3·X3 + 0,6·X4 + 1,0·X5</span>
        <p>X1 = capital de giro líquido ÷ ativo; X2 = (reservas de lucro + lucros/prejuízos acumulados) ÷ ativo; X3 = EBIT ÷ ativo; X4 = valor de mercado ÷ passivo total; X5 = receita ÷ ativo. Zonas: &gt; 2,99 segura; 1,81–2,99 cinza; &lt; 1,81 alerta. O modelo original foi desenhado para indústrias; a leitura em outros setores é aproximada.</p>
        <p><b>Sinais de alerta exibidos na Visão geral:</b> lucro negativo; payout &gt; 100% ou N/A por prejuízo; dívida líquida &gt; 3× EBITDA; FCL negativo em dois exercícios; receita caindo por dois anos; F-Score ≤ 3; M-Score &gt; −1,78; accruals &gt; 10% do ativo. Critérios não avaliados aparecem como N/A e não contam como “aprovados”.</p>

        <h2 id="valuation">5. Valuation: modelos, premissas e faixa</h2>
        <div className="callout callout-warn"><b>Nunca há um “preço justo” único.</b> Cada modelo é um cenário condicionado a premissas. A aba Valuation mostra os valores numa régua horizontal (menor–maior) e o preço de mercado como marcador separado. Preço abaixo de um modelo não é recomendação de compra.</div>
        <h3>Graham Number e Graham revisado</h3>
        <span className="formula">Graham Number = √(22,5 × LPA × VPA) &nbsp;(somente se LPA &gt; 0 e VPA &gt; 0)<br />Graham revisado = LPA × (8,5 + 2g) × 4,4 ÷ Y</span>
        <p>g padrão = 10% a.a. (faixa 0–15%; a UI permite simular localmente outros valores), Y = taxa real da NTN-B longa do Tesouro Transparente (% a.a.). Se o Tesouro falhar, usamos 6,5% a.a. rotulado como <em>fallback</em>. O snapshot guarda cenários com g = 5/10/15%.</p>
        <h3>Bazin</h3>
        <span className="formula">Preço-teto = média(DPA dos últimos 5 exercícios) ÷ yield_alvo</span>
        <p>DPA por exercício = (dividendos + JCP pagos na DFC) ÷ ações totais. Yield padrão 6% a.a.; opções 8%, 10%, 12% e “NTN-B + 2 p.p.” (NTN-B ~10 anos). A UI sempre mostra as flags: payout &gt; 100%, lucro negativo, FCL &lt; dividendos+JCP pagos, dividendo atípico (último DPA &gt; média dos anos anteriores + 2σ) e média com menos de 5 anos. Também exibimos TIR implícita simples (DPA médio ÷ preço) e prêmio do DY 12m sobre a NTN-B.</p>
        <h3>RIM / Ohlson — modelo primário para bancos e seguros</h3>
        <span className="formula">V₀ = B₀ + Σ<sub>t=1..10</sub> (ROE<sub>t</sub> − Ke)·B<sub>t−1</sub> ÷ (1+Ke)<sup>t</sup><br />ROE<sub>t</sub>: decaimento linear de ROE₀ (média 5a, limitada a 5–50%) até Ke em 10 anos &nbsp;·&nbsp; B<sub>t</sub> = B<sub>t−1</sub>·[1 + ROE<sub>t</sub>·(1 − payout_ref)]</span>
        <p>B₀ = VPA; payout_ref = média dos payouts dos últimos 3 anos (limitada a 0–100%; se não houver, usa o payout corrente). Após t = 10, ROE = Ke, então não há valor terminal adicional. Ke = Rf + β × ERP_BR, com Rf real = NTN-B ~10 anos (Tesouro; fallback 6,5% rotulado), β = 1,0 e ERP_BR = 7,3% a.a. (prêmio de risco Brasil, premissa constante documentada, inspirada em ERP maduro + CRP). O RIM também é calculado para não financeiras quando há dados, mas o modelo primário destas é o DCF.</p>
        <h3>DCF FCFF — cenários (não financeiras)</h3>
        <span className="formula">FCFF = EBIT × (1 − t) + D&amp;A − ΔCG − Capex &nbsp;·&nbsp; t = |IR+CSLL| ÷ EBT (0–50%; premissa 34% se EBT ≤ 0)<br />WACC = E/(D+E)·Ke + D/(D+E)·Kd·(1−t) &nbsp;·&nbsp; Kd = despesa financeira ÷ dívida bruta (limitado a 6–20%)<br />EV = Σ<sub>t=1..5</sub> FCFF<sub>t</sub>/(1+WACC)<sup>t</sup> + [FCFF₅·(1+g<sub>perp</sub>)/(WACC − g<sub>perp</sub>)]/(1+WACC)⁵ &nbsp;·&nbsp; Valor por ação = (EV − dívida líquida) ÷ ações</span>
        <p>Projeção explícita de 5 anos. Receita cresce à taxa base g (CAGR de receita de 5 anos, limitado a −10%..+15%; 0% se não houver histórico); margem EBIT, D&amp;A/receita, capex/receita e ΔCG/receita partem do último exercício. g perpétuo = 3,5% a.a. nominal (premissa de inflação de longo prazo). Cenários: <b>conservador</b> = crescimento −2 p.p., margem EBIT −2 p.p., WACC +1 p.p.; <b>otimista</b> = +2/+2/−1 p.p.; base = sem ajuste. Se faltar qualquer input crítico (receita, EBIT, D&amp;A, capex, dívida líquida, dívida bruta, circulante, ações), o DCF é N/A com motivo. Para financeiras, N/A.</p>
        <h3>Reverse DCF</h3>
        <p>Com as demais premissas do cenário base fixas, resolvemos por bisseção (até 80 iterações) o crescimento perpétuo g que iguala o valor por ação ao preço de mercado, dentro de [−10%, min(30%, WACC − 1 p.p.)]. Também resolvemos a variação de margem EBIT necessária (faixa [−20, +30] p.p.) mantendo g = 3,5%. Se o preço não é reproduzido no intervalo, o status é <b>fora de faixa</b> — não forçamos um número. A UI mostra o g implícito nominal e sua aproximação real, deflacionada por 3,5%.</p>
        <h3>Múltiplos vs setor</h3>
        <p>P/L, P/VP, EV/EBITDA, DY, ROE, margem líquida e P/FCL (market cap ÷ FCL) são comparados com a mediana e o percentil do setor (mín. 3 empresas). Para financeiras, EV/EBITDA e P/FCL ficam N/A.</p>

        <h2 id="defensivos">6. Critérios defensivos de Graham</h2>
        <ol>
          <li><b>Porte:</b> receita líquida anual ≥ R$ 1 bilhão (limiar metodológico adaptado; a regra original usava faturamento mínimo). N/A para financeiras, cuja receita de intermediação não é comparável.</li>
          <li><b>Liquidez corrente ≥ 2.</b></li>
          <li><b>Dívida de longo prazo &lt; capital de giro líquido</b> (ativo circulante − passivo circulante).</li>
          <li><b>Lucro positivo nos últimos 10 exercícios</b> — exige a série completa de 10 DFP; se faltar qualquer ano, N/A.</li>
          <li><b>LPA atual &gt; LPA de 3 anos atrás</b>; se indisponível, crescimento do LPA ≥ 33% em 10 anos.</li>
          <li><b>P/L ≤ 15</b> — usamos o P/L corrente como proxy do P/L médio; a v1 não tem série histórica de preços para calcular a média de P/L.</li>
          <li><b>P/VP ≤ 1,5</b> ou <b>P/L × P/VP ≤ 22,5</b>.</li>
        </ol>
        <p>Cada critério recebe ✓ (atende), ✗ (não atende) ou N/A com o valor e o modo de cálculo. Não é um selo de qualidade nem recomendação. O percentual de aprovados é usado apenas como filtro no screener.</p>

        <h2 id="proventos">7. Proventos</h2>
        <p>O total anual de dividendos + JCP pagos vem da DFC_MI consolidada (linhas de pagamento na seção de financiamento). DPA = total ÷ ações totais; payout = total ÷ lucro líquido; cobertura por FCO = FCO ÷ total pago. Anos sem linha de pagamento ficam N/A — não inferimos proventos pela variação do PL. <b>Sem BRAPI_TOKEN</b>, não há eventos por data-ex: a tabela por evento e a linha do tempo mensal ficam indisponíveis, o DY é marcado aproximado e a conciliação CVM × brapi não é exibida. <b>Com token</b>, eventos <code>cashDividends</code> são normalizados em DIV/JCP; a conciliação soma eventos por ano da data-ex × ações e compara com o total pago da CVM, exibindo aviso quando a divergência absoluta passa de 10% (diferenças de competência podem existir).</p>

        <h2 id="tecnica">8. Análise técnica — 25 indicadores descritivos</h2>
        <p>Indicadores usam preços <b>ajustados</b> (<code>close_adj</code>; OHLC ajustado na mesma proporção) e volume bruto. O snapshot oficial é calculado no ETL (Python/pandas) e guardado em <code>indicators_tech</code>; a aba Técnica exige ao menos <b>60 barras</b> (SMA200 só existe a partir de 200). Convenções: RSI, ATR e ADX com suavização de Wilder (seed = média simples); EMA com seed = SMA do período; desvio-padrão de Bollinger populacional; Keltner = EMA20 ± 1,5×ATR14.</p>
        <ul>
          <li><b>Tendência:</b> SMA 20/50/200; EMA 9/21; MACD (12,26,9) com sinal e histograma; ADX 14 com DI+ e DI−; Donchian 20; cruzamentos SMA50×SMA200, EMA9×EMA21 e MACD×sinal (último tipo e data).</li>
          <li><b>Momento e volatilidade:</b> RSI 14; Estocástico (14,3,3); CCI 20; Williams %R 14; ROC 12; ATR 14; Bollinger (20, 2σ) e largura; Keltner (20, 1,5×ATR) e largura; drawdown máximo da série.</li>
          <li><b>Volume e fluxo de preço:</b> OBV; linha de Acumulação/Distribuição (A/D); Chaikin Oscillator (3,10); MFI 14; volume relativo (volume ÷ média 20); z-score do volume (20); Amihud 21 = média de |retorno| ÷ volume financeiro × 10⁶.</li>
          <li><b>Estrutura:</b> volume profile de 50 bins no último ano (preço típico = (H+L+C)/3; POC = bin de maior volume; VAH/VAL = área de 70% ao redor do POC; HVN/LVN = extremos locais de volume); suportes/resistências por pivôs de 5 barras agrupados em ±0,75%, força = nº de toques, até 5 acima e 5 abaixo; dias sem negócio em 63 sessões de mercado; Roll spread = 2·√(−cov(Δp<sub>t</sub>, Δp<sub>t−1</sub>)) em 21 dias, ou N/A se a covariância não for negativa.</li>
          <li><b>VWAP:</b> não exibido. O VWAP acumulado exigiria dados intradiários, que não fazem parte do contrato de fontes; não usamos proxy diário como se fosse VWAP.</li>
          <li><b>Regime:</b> tendência = alta se preço &gt; SMA200 e inclinação da SMA50 (regressão de 20 dias) &gt; 0; baixa no caso oposto; senão lateral. Força: ADX &lt; 20 fraca, 20–40 moderada, &gt; 40 forte. Volatilidade: ATR14 ÷ fechamento &lt; 2% baixa, 2–4% média, &gt; 4% alta (referência para ações).</li>
        </ul>
        <p><b>Leituras textuais</b> são frases neutras e condicionadas (ex.: “RSI 14 em 71: acima de 70 é zona convencionalmente chamada de sobrecompra; mede velocidade da alta, não indica reversão”). Nenhum indicador é tratado como previsão. Overlays e painéis da aba Técnica são calculados no navegador a partir das cotações para visualização; os números exibidos como “snapshot” vêm do ETL.</p>

        <h2 id="fluxo">9. Fluxo, aluguel e insiders</h2>
        <p><b>O que não é público não existe:</b> sem book/tape, sem fluxo estrangeiro diário por ativo e sem dados de corretora. A aba Fluxo explica isso e mostra apenas:</p>
        <ul>
          <li><b>Short interest (aluguel):</b> soma de <code>StockBalance</code> em <code>BTBLendingOpenPosition</code> (B3 BDI) excluindo linhas “Total”. O percentual é posição em aberto ÷ ações totais líquidas de tesouraria (CVM). Como o free float não é coletado nesta v1, o rótulo é <b>“% das ações emitidas (free float indisponível)”</b> — não é short interest sobre free float. A taxa de aluguel (BTBLoanBalance) não é coletada; aparece N/A com essa justificativa, distinta de “sem posição”.</li>
          <li><b>Insiders (CVM VLMO):</b> usamos a versão mais recente por (CNPJ, data de referência). “Compra à vista”, “Compra a termo” e “Compra” entram como compras; “Venda à vista”, “Venda à termo” e “Venda” como vendas. Quantidade e volume financeiro são agregados por dia e mês da companhia (todos os tickers do mesmo CNPJ recebem o mesmo fluxo). Saldos iniciais, posse, empréstimos, desdobramentos e outros movimentos societários não entram no fluxo, mas as transações com data ficam em <code>insider_tx</code> e as 15 mais recentes aparecem na ficha.</li>
          <li><b>Indicadores de fluxo de preço/volume:</b> MFI 14, OBV e inclinação 20d, A/D, Chaikin, z-score de volume, Amihud 21, dias sem negócio, Roll spread e drawdown — todos descritivos.</li>
        </ul>

        <h2 id="carteira">10. Carteira, comparador, screener e alertas</h2>
        <h3>Carteira</h3>
        <p>As posições são manuais (ticker, quantidade, preço médio, data de entrada, notas) e ficam nas tabelas <code>portfolio_positions</code> e <code>portfolio_trades</code> do usuário local. Valor atual = quantidade × último fechamento; resultado = valor atual − custo; rentabilidade = resultado ÷ custo (não é retorno ponderado no tempo nem inclui proventos reinvestidos). O import CSV aceita <code>;</code> ou <code>,</code>, preço com vírgula ou ponto e data AAAA-MM-DD ou DD/MM/AAAA; a importação é tudo-ou-nada (se houver erro em qualquer linha, nada é gravado) e atualiza posições existentes do mesmo ticker. <b>CDI</b> = acumulação da série diária SGS 12 entre a data de entrada e o último fechamento; se a entrada for anterior à série carregada, N/A (sem extrapolar). <b>IBOV</b> = variação de preço do BOVA11 entre a entrada e o último fechamento, rotulado como proxy negociado (não é o nível oficial do índice). <b>Proventos por posição</b> = Σ valor por ação com data-ex entre a entrada e o último fechamento × quantidade atual, somente quando há eventos brapi; sem token, N/A (a CVM só publica totais).</p>
        <h3>Screener e comparador</h3>
        <p>O screener aplica filtros combináveis sobre o último snapshot de cada ativo; ao preencher um filtro, ativos com N/A naquela métrica são excluídos (ausência não vira zero). Presets são apenas atalhos para combinações de filtros. O comparador aceita até 5 ativos e destaca “melhor/pior” somente entre os selecionados e apenas em métricas com direção definida (ex.: menor P/L, maior ROE); modelos de valuation não recebem destaque de melhor/pior. Nenhum dos dois é recomendação.</p>
        <h3>Alertas</h3>
        <p>São armazenados em <code>alerts</code> e avaliados no job <code>compute</code>, não a cada requisição. Regras: <code>preco_acima</code> dispara se fechamento ≥ limite; <code>preco_abaixo</code> se ≤ limite; <code>preco_teto</code> se fechamento ≤ preço-teto de Bazin 6% do snapshot (ou teto próprio); <code>dy_acima</code> se DY 12m ≥ valor em %; <code>provento_anunciado</code> se houver evento com data-ex entre 7 dias antes e 60 dias depois da avaliação (exige eventos brapi). Alertas pausados não são avaliados. Não há envio de e-mail nem execução de ordens.</p>

        <h2 id="limitacoes">11. Limitações, bloqueios e o que fica N/A</h2>
        <ul>
          <li><b>Sem intraday:</b> não há dados intradiários; VWAP não é exibido e não há gráfico de candles intradiário. Fluxo estrangeiro diário, book e tape não são públicos no contrato — não existem na Bússola.</li>
          <li><b>Sem eventos por ação sem token:</b> o brapi sem token só atende 4 tickers em janela de 3 meses; por isso o job brapi só roda com <code>BRAPI_TOKEN</code>. Sem ele, DY é aproximado pela DFC, não há marcadores de proventos no gráfico (série ajustada = bruta), a tabela por evento fica indisponível e a conciliação não é exibida.</li>
          <li><b>Sem ITR/TTM:</b> só DFP anual; a aba trimestral fica em estado vazio. Não há TTM estimado.</li>
          <li><b>Sem free float:</b> o short interest usa ações emitidas líquidas de tesouraria como denominador e é rotulado assim. A taxa média de aluguel (BTBLoanBalance) não é coletada.</li>
          <li><b>FIIs e ETFs:</b> não têm DFP de companhia aberta no contrato; fundamentos, valuation e proventos CVM ficam N/A. Preço, gráfico, técnica e fluxo (aluguel/insiders quando aplicável) continuam disponíveis. Informe mensal de FII não é exibido nesta versão.</li>
          <li><b>Índices:</b> o contrato não traz nível oficial de IBOV/IFIX; o cartão macro mostra um <b>proxy</b> de variação da carteira vigente (pesos × retornos dos membros com cotação), com cobertura e data da carteira. Não é o índice oficial.</li>
          <li><b>Foco (Focus/BCB):</b> as medianas de expectativas de mercado não são coletadas nesta versão; não inventamos projeções.</li>
          <li><b>Setor:</b> usa <code>Setor_Atividade</code> do FCA; mediana só com ≥ 3 empresas válidas no setor. “Não classificado” não recebe mediana.</li>
          <li><b>Dados de terceiros:</b> podem conter atrasos, reapresentações e erros; o ponto-in-time é registrado por versão e <code>DT_RECEB</code>, mas não reconstruímos o histórico de preços ponto-in-time para cada relatório.</li>
          <li><b>Infra local:</b> neste ambiente o Docker não estava acessível sem senha; a aplicação roda com PostgreSQL 16.2 local (binários pgserver) em 127.0.0.1:5433 e Next.js em 127.0.0.1:3100. Detalhes em <code>docs/BLOQUEIOS.md</code> e <code>docs/AMBIENTE.md</code>. Todos os serviços escutam apenas em loopback; o acesso remoto é por túnel SSH/tailnet.</li>
        </ul>

        <h2 id="changelog">12. Changelog e versão</h2>
        <div className="changelog-item"><div className="ver">1.0.0</div><div><b>25/12/2026 — versão inicial.</b> Catálogo CVM (FCA/DFP), COTAHIST 2025–2026, 10 anos de DFP (2016–2025), macro (Selic, CDI, IPCA 12m, PTAX, NTN-B), Tesouro Transparente, BDI aluguel, VLMO insiders, carteiras de índices e proxy IBOV/IFIX. Indicadores fundamentalistas, F-Score, Beneish, Altman, accruals, Graham Number/revisado, Bazin, RIM, DCF FCFF em 3 cenários, Reverse DCF, defensivos de Graham, mediana/percentil setorial, 25 indicadores técnicos + volume profile + pivôs, fluxo, screener com presets/CSV, comparador de 5 ativos, carteira manual com import CSV e benchmarks CDI/BOVA11, watchlist e alertas, status/frescor, página de metodologia. Testes Python e TypeScript; backup/restauração documentados.</div></div>
        <p className="mt-3"><Link href="/status" className="accent">Ver status e frescor dos dados</Link> · <Link href="/screener" className="accent">Abrir screener</Link> · <span className="muted">Documento técnico completo em <code>docs/METODOLOGIA.md</code>.</span></p>
      </article>
    </div>
  );
}
