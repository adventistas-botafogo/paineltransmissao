// Diagnóstico do OBS para os overlays — SÓ LÊ, não altera nenhuma configuração do OBS.
// Uso: "Diagnóstico.bat" na pasta do pacote (ou: node obs-cli/diagnostico.mjs).
// Gera a pasta diagnostico/<data_hora>/ com relatorio.txt, dados.json e imagens, e um .zip dela.
//
// O que ele faz no OBS: apenas pedidos de leitura (versão, vídeo, cenas, fontes, configurações das fontes,
// estado da transmissão) e capturas de imagem (GetSourceScreenshot), que não mudam nada.
// O teste de entrada (opcional) só roda se a transmissão e a gravação estiverem DESLIGADAS e você confirmar.
import { conectar } from "./obs-ws.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { networkInterfaces, hostname, release } from "node:os";
import { execFileSync } from "node:child_process";
import { createInterface } from "node:readline/promises";

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = resolve(AQUI, "..");
const PREFIXO = "Overlays Igreja - ";
const PAINEL = "http://127.0.0.1:3030";
const agora = new Date();
const dd = (n) => String(n).padStart(2, "0");
const carimbo = `${agora.getFullYear()}-${dd(agora.getMonth() + 1)}-${dd(agora.getDate())}_${dd(agora.getHours())}h${dd(agora.getMinutes())}`;
const PASTA = join(RAIZ, "diagnostico", carimbo);
mkdirSync(PASTA, { recursive: true });

const linhas = [];
const dados = { quando: agora.toISOString() };
const achados = [];          // problemas encontrados, em português simples
const log = (s = "") => { linhas.push(s); console.log(s); };
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const tentar = async (f) => { try { return await f(); } catch (e) { return { erro: e.message }; } };

log("DIAGNÓSTICO DOS OVERLAYS — Adventistas Botafogo");
log(`Data: ${agora.toLocaleString("pt-BR")}   PC: ${hostname()}   Windows ${release()}`);
log("Este diagnóstico só LÊ o OBS. Nenhuma configuração é alterada.");
log("");

// ---------- pacote e rede ----------
dados.pacote = await tentar(async () => JSON.parse((await import("node:fs")).readFileSync(join(RAIZ, "versao.json"), "utf8")));
log(`Versão do pacote: ${dados.pacote.versao || "?"}   Node ${process.version}`);
dados.rede = Object.entries(networkInterfaces()).flatMap(([n, l]) => l.filter((i) => i.family === "IPv4" && !i.internal).map((i) => `${n}: ${i.address}`));
log(`Rede: ${dados.rede.join("  |  ") || "nenhuma"}`);

// ---------- painel ----------
dados.painel = await tentar(async () => {
  const r = await fetch(`${PAINEL}/eventos?canal=painel`, { signal: AbortSignal.timeout(3000) });
  // lê o fluxo de eventos até chegar a primeira mensagem de estado
  const leitor = r.body.getReader();
  let texto = "";
  for (let i = 0; i < 20; i++) {
    const { value, done } = await leitor.read();
    if (done) break;
    texto += new TextDecoder().decode(value);
    const linha = texto.split("\n").find((l) => l.startsWith("data: ") && l.includes('"tipo":"estado"') && l.trim().endsWith("}"));
    if (linha) { leitor.cancel(); const m = JSON.parse(linha.slice(6)); return { aberto: true, versao: m.versao, estado: m.estado }; }
  }
  leitor.cancel();
  throw new Error("o painel respondeu, mas não mandou o estado");
});
if (dados.painel.aberto) {
  const o = dados.painel.estado.obs;
  log(`Painel: aberto (v${dados.painel.versao}). Vê o OBS: ${o.conectado ? "sim" : "não"}; cena "${o.cena}"; faltando na cena: ${o.faltando?.join(", ") || "nada"}`);
  if (o.faltando?.length) achados.push(`Faltam na cena "${o.cena}": ${o.faltando.join(", ")} (o painel resolve com "Instalar no OBS").`);
  for (const p of ["lower-third.html", "qrcode.html", "engajamento.html", "logo.html"]) {
    const st = await tentar(async () => (await fetch(`${PAINEL}/overlay/${p}`, { signal: AbortSignal.timeout(3000) })).status);
    if (st !== 200) achados.push(`O painel não entregou ${p} (resposta ${JSON.stringify(st)}).`);
  }
} else {
  log(`Painel: NÃO está aberto (${dados.painel.erro}). Abra o "Abrir painel.bat" e rode o diagnóstico de novo para um resultado completo.`);
  achados.push("O painel não estava aberto: as fontes do OBS não têm de onde carregar os overlays.");
}
log("");

// ---------- OBS ----------
let obs;
try { obs = await conectar(); }
catch (e) {
  log(`OBS: não conectou — ${e.message}`);
  achados.push("Não foi possível conectar ao OBS (ele está aberto? Ferramentas > Configurações do servidor WebSocket > Ativar).");
  fim();
}

// ---------- versões e ambiente ----------
log("VERSÕES E AMBIENTE");
const v = await obs.req("GetVersion");
dados.obsVersao = { obs: v.obsVersion, websocket: v.obsWebSocketVersion, rpc: v.rpcVersion, plataforma: v.platform, sistema: v.platformDescription, pedidosDisponiveis: v.availableRequests?.length, formatosDeImagem: v.supportedImageFormats };
const maior = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return true; };
const okObs = maior(v.obsVersion, "28.0.0"), okWs = maior(v.obsWebSocketVersion, "5.0.0");
log(`OBS ${v.obsVersion} ${okObs ? "(ok)" : "(ANTIGO: precisa 28 ou mais)"}   WebSocket ${v.obsWebSocketVersion} ${okWs ? "(ok)" : "(ANTIGO: precisa 5.x)"}   RPC ${v.rpcVersion}`);
log(`Sistema: ${v.platformDescription}`);
if (!okObs) achados.push(`O OBS ${v.obsVersion} é antigo; o painel precisa do OBS 28 ou mais novo (que já traz o WebSocket 5).`);
if (!okWs) achados.push(`O WebSocket ${v.obsWebSocketVersion} é antigo; o painel usa o protocolo 5.x.`);
for (const r of ["GetSourceScreenshot", "CreateInput", "SetInputSettings", "PressInputPropertiesButton", "CreateSceneItem"])
  if (!v.availableRequests?.includes(r)) achados.push(`O WebSocket deste OBS não tem o comando ${r}, que o painel usa.`);

// configuração do WebSocket (do arquivo do OBS; a senha nunca é mostrada)
dados.websocketConfig = await tentar(async () => {
  const c = (await import("./obs-ws.mjs")).lerConfigObs();
  return { ligado: c.server_enabled, porta: c.server_port, comSenha: c.auth_required, temSenhaGravada: !!c.server_password };
});
log(`WebSocket: ${dados.websocketConfig.erro ? `config não lida (${dados.websocketConfig.erro})` : `ligado ${dados.websocketConfig.ligado ? "sim" : "NÃO"}, porta ${dados.websocketConfig.porta}, senha ${dados.websocketConfig.comSenha ? "sim" : "não"}`}`);

// perfil e coleção de cenas em uso (os nomes ajudam a saber qual configuração da igreja está ativa)
const perfis = await tentar(() => obs.req("GetProfileList"));
const colecoes = await tentar(() => obs.req("GetSceneCollectionList"));
dados.perfil = { atual: perfis.currentProfileName, todos: perfis.profiles };
dados.colecao = { atual: colecoes.currentSceneCollectionName, todas: colecoes.sceneCollections };
log(`Perfil: "${perfis.currentProfileName}" (de ${perfis.profiles?.length})   Coleção de cenas: "${colecoes.currentSceneCollectionName}" (de ${colecoes.sceneCollections?.length})`);

// serviço de transmissão: só o tipo e o servidor — a chave do YouTube NÃO é lida para o relatório
const serv = await tentar(() => obs.req("GetStreamServiceSettings"));
dados.transmissao = serv.erro ? serv : { tipo: serv.streamServiceType, servico: serv.streamServiceSettings?.service, servidor: serv.streamServiceSettings?.server, temChave: !!serv.streamServiceSettings?.key };
log(`Serviço: ${dados.transmissao.servico || dados.transmissao.tipo || "?"}   Servidor: ${dados.transmissao.servidor || "?"}   Chave configurada: ${dados.transmissao.temChave ? "sim (não copiada)" : "não"}`);

// desempenho agora
const st = await tentar(() => obs.req("GetStats"));
dados.desempenho = st;
if (!st.erro) {
  log(`Desempenho: CPU do OBS ${st.cpuUsage?.toFixed(1)}%   memória ${Math.round(st.memoryUsage)} MB   ${st.activeFps?.toFixed(1)} fps   render médio ${st.averageFrameRenderTime?.toFixed(2)} ms`);
  log(`Quadros perdidos — render: ${st.renderSkippedFrames}/${st.renderTotalFrames}   saída: ${st.outputSkippedFrames}/${st.outputTotalFrames}   disco livre: ${Math.round(st.availableDiskSpace / 1024)} GB`);
}

// saídas do OBS (transmissão, gravação, câmera virtual…)
const saidas = await tentar(() => obs.req("GetOutputList"));
dados.saidasLista = saidas.outputs?.map((o) => ({ nome: o.outputName, tipo: o.outputKind, ativa: o.outputActive, largura: o.outputWidth, altura: o.outputHeight }));
if (dados.saidasLista) log(`Saídas: ${dados.saidasLista.map((o) => `${o.nome}${o.ativa ? " (ATIVA)" : ""}`).join(", ")}`);

const tipos = (await obs.req("GetInputKindList", { unversioned: true })).inputKinds;
dados.tiposDeFonte = tipos;
dados.temNavegador = tipos.includes("browser_source");
log(`Fonte "Navegador" (browser_source): ${dados.temNavegador ? "disponível" : "NÃO DISPONÍVEL"}`);
if (!dados.temNavegador) achados.push("Este OBS não tem o tipo 'Navegador' (browser_source). Sem ele os overlays não aparecem.");

log("");

const video = await obs.req("GetVideoSettings");
dados.video = video;
const fps = (video.fpsNumerator / video.fpsDenominator).toFixed(2);
log(`Canvas (base): ${video.baseWidth}×${video.baseHeight}   Saída: ${video.outputWidth}×${video.outputHeight}   ${fps} fps`);
if (video.baseWidth !== 1920 || video.baseHeight !== 1080)
  achados.push(`O canvas do OBS é ${video.baseWidth}×${video.baseHeight}, mas os overlays são 1920×1080: sem ajuste de tamanho, nome, QR e chamadas ficam fora da área visível.`);

const stream = await tentar(() => obs.req("GetStreamStatus"));
const grav = await tentar(() => obs.req("GetRecordStatus"));
const studio = await tentar(() => obs.req("GetStudioModeEnabled"));
dados.saidas = { transmitindo: !!stream.outputActive, gravando: !!grav.outputActive, modoEstudio: !!studio.studioModeEnabled };
log(`Transmitindo: ${dados.saidas.transmitindo ? "SIM" : "não"}   Gravando: ${dados.saidas.gravando ? "sim" : "não"}   Modo estúdio: ${dados.saidas.modoEstudio ? "sim" : "não"}`);

const programa = (await obs.req("GetCurrentProgramScene")).currentProgramSceneName;
const previa = dados.saidas.modoEstudio ? (await tentar(() => obs.req("GetCurrentPreviewScene"))).currentPreviewSceneName : null;
log(`Cena no ar (programa): "${programa}"${previa ? `   Cena na prévia (modo estúdio): "${previa}"` : ""}`);
log("");

// cenas e itens (de cima para baixo, como aparecem no OBS)
const { scenes } = await obs.req("GetSceneList");
const { inputs } = await obs.req("GetInputList");
const tipoDe = Object.fromEntries(inputs.map((i) => [i.inputName, i.unversionedInputKind || i.inputKind]));
dados.cenas = {};
log("CENAS E CAMADAS (de cima para baixo; [x] = olho fechado)");
for (const s of scenes.slice().reverse()) {
  const nome = s.sceneName;
  const { sceneItems } = await obs.req("GetSceneItemList", { sceneName: nome });
  dados.cenas[nome] = sceneItems;
  log(`• ${nome}${nome === programa ? "   ← NO AR" : ""}${nome === previa ? "   ← PRÉVIA" : ""}`);
  for (const it of sceneItems.slice().reverse()) {
    const t = it.sceneItemTransform;
    const tipo = it.isGroup ? "grupo" : tipoDe[it.sourceName] || it.sourceType;
    const marca = it.sourceName.startsWith(PREFIXO) ? " ◆" : "";
    log(`    ${it.sceneItemEnabled ? "[ ]" : "[x]"} ${it.sourceName} (${tipo})  pos ${Math.round(t.positionX)},${Math.round(t.positionY)}  escala ${t.scaleX.toFixed(2)}×${t.scaleY.toFixed(2)}  tamanho ${Math.round(t.width)}×${Math.round(t.height)}${t.cropLeft || t.cropRight || t.cropTop || t.cropBottom ? "  CORTADO" : ""}${it.sceneItemLocked ? "  trancado" : ""}${marca}`);
  }
}
log("");

// fontes dos overlays
dados.fontes = {};
log("FONTES DOS OVERLAYS");
const nossas = inputs.filter((i) => i.inputName.startsWith(PREFIXO));
if (!nossas.length) achados.push("Nenhuma fonte 'Overlays Igreja - …' existe no OBS: clique em 'Instalar no OBS' no painel.");
for (const i of nossas) {
  const cfg = (await obs.req("GetInputSettings", { inputName: i.inputName })).inputSettings;
  const ondeEsta = Object.entries(dados.cenas).filter(([, its]) => its.some((x) => x.sourceName === i.inputName)).map(([c]) => c);
  const ativo = await tentar(() => obs.req("GetSourceActive", { sourceName: i.inputName }));
  dados.fontes[i.inputName] = { tipo: i.unversionedInputKind, cfg, cenas: ondeEsta, ativo };
  log(`• ${i.inputName}: ${cfg.url || cfg.local_file || "(sem URL)"}  ${cfg.width}×${cfg.height}  cenas: ${ondeEsta.join(", ") || "nenhuma"}  no ar agora: ${ativo.videoActive ? "sim" : "não"}`);
  if (!ondeEsta.includes(programa)) achados.push(`"${i.inputName}" não está na cena que vai ao ar ("${programa}").`);
  const item = (dados.cenas[programa] || []).find((x) => x.sourceName === i.inputName);
  if (item && !item.sceneItemEnabled) achados.push(`"${i.inputName}" está com o olho fechado na cena "${programa}".`);
  if (item) {
    const t = item.sceneItemTransform;
    const larguraNaTela = t.width, alturaNaTela = t.height;
    if (Math.abs(larguraNaTela - video.baseWidth) > 2 || Math.abs(alturaNaTela - video.baseHeight) > 2 || Math.round(t.positionX) !== 0 || Math.round(t.positionY) !== 0)
      achados.push(`"${i.inputName}" na cena "${programa}" ocupa ${Math.round(larguraNaTela)}×${Math.round(alturaNaTela)} a partir de ${Math.round(t.positionX)},${Math.round(t.positionY)}; para ficar certo deveria cobrir o canvas inteiro (${video.baseWidth}×${video.baseHeight} a partir de 0,0).`);
  }
  if (cfg.is_local_file) achados.push(`"${i.inputName}" está como arquivo local, não pelo painel.`);
}
// fontes que ficam por cima das nossas na cena no ar
const itensPrograma = dados.cenas[programa] || [];
const indiceMin = Math.min(...itensPrograma.filter((x) => x.sourceName.startsWith(PREFIXO)).map((x) => x.sceneItemIndex));
const porCima = itensPrograma.filter((x) => x.sceneItemIndex > indiceMin && !x.sourceName.startsWith(PREFIXO) && x.sceneItemEnabled);
if (isFinite(indiceMin) && porCima.length) log(`Camadas acima dos overlays na cena no ar: ${porCima.map((x) => x.sourceName).join(", ")}`);
log("");

// imagens (captura não altera nada)
async function foto(fonte, arquivo) {
  const r = await tentar(() => obs.req("GetSourceScreenshot", { sourceName: fonte, imageFormat: "png", imageWidth: 960 }));
  if (r.imageData) writeFileSync(join(PASTA, arquivo), Buffer.from(r.imageData.split(",")[1], "base64"));
  return !r.erro;
}
await foto(programa, "cena-no-ar.png");
for (const i of nossas) await foto(i.inputName, `fonte-${i.inputName.slice(PREFIXO.length).toLowerCase()}.png`);
log(`Imagens salvas: cena no ar e cada fonte dos overlays.`);

// ---------- teste de entrada (opcional e protegido) ----------
if (dados.painel.aberto && nossas.length) {
  if (dados.saidas.transmitindo || dados.saidas.gravando) {
    log("Teste de entrada: PULADO, porque o OBS está transmitindo ou gravando.");
  } else {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const resp = (await rl.question("\nFazer o teste de entrada? Mostra um nome de teste por ~4 s no OBS (nada vai ao ar, a transmissão está desligada). [s/n] ")).trim().toLowerCase();
    rl.close();
    linhas.push(`Teste de entrada: resposta "${resp}"`);
    if (resp.startsWith("s")) {
      const api = (corpo) => fetch(`${PAINEL}/api/lt`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
      await api({ acao: "entrar", nome: "Teste do diagnóstico", linha: "@adventistasbotafogo", duracao: 0 });
      await espera(2500);
      await foto(programa, "teste-cena-no-ar.png");
      await foto(`${PREFIXO}Nome`, "teste-fonte-nome.png");
      await api({ acao: "sair" });
      log("Teste de entrada: feito (imagens teste-*.png). O nome de teste já saiu.");
    }
  }
}

fim();

function fim() {
  log("");
  log("O QUE CHAMOU ATENÇÃO");
  if (achados.length) achados.forEach((a) => log(`- ${a}`)); else log("- Nada de errado encontrado automaticamente.");
  writeFileSync(join(PASTA, "relatorio.txt"), linhas.join("\r\n"), "utf8");
  writeFileSync(join(PASTA, "dados.json"), JSON.stringify({ ...dados, achados }, null, 2), "utf8");
  obs?.fechar();
  let zip = "";
  try {
    zip = join(RAIZ, "diagnostico", `diagnostico-${carimbo}.zip`);
    execFileSync(join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe"), ["-a", "-c", "-f", zip, "-C", join(RAIZ, "diagnostico"), carimbo]);
  } catch { zip = ""; }
  console.log(`\nPronto. Resultado em:\n  ${PASTA}${zip ? `\n  ${zip}  (mande este arquivo)` : ""}`);
  process.exit(0);
}
