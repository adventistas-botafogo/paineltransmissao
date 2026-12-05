# Overlays da transmissão — Adventistas Botafogo

Elementos animados para a live do culto no YouTube, inseridos no OBS e controlados por voluntários num painel web próprio.
O usuário fala português; responda em português.

## Estrutura
- `overlays OBS/html/` — os overlays (fontes de navegador 1920×1080, fundo transparente):
  `lower-third.html` (nome), `qrcode.html`, `engajamento.html` (chamadas), `logo.html`. Tema e fontes em `tema.css` e `fontes/`.
  Cada overlay tem três modos: `?controle=1` (comandado pelo painel via SSE), `?previa=1` (prévia do painel via postMessage) e avulso (texto pela URL).
- `overlays OBS/painel/` — painel do operador: `servidor.mjs` (Node puro, sem dependências, porta 3030, SSE nos canais `painel` e `overlay`) e `publico/` (index.html, painel.css, painel.js).
  Listas salvas em `painel/dados/predefinicoes.json` (fora do git; o pacote leva só `predefinicoes-inicial.json`).
- `overlays OBS/obs-cli/` — conexão com o OBS (obs-websocket v5, porta 4455; a senha é lida de `%APPDATA%/obs-studio/plugin_config/obs-websocket/config.json`).
- `overlays OBS/logo/` — PNGs 1920×1080 do logo do canto (cada arquivo é uma versão no painel).
- `overlays OBS/pacote/` — `gerar-pacote.ps1` monta o zip portátil (com Node) para o PC da igreja; guia `COMO INSTALAR.txt`.
- `projetos/Overlays Culto - Adventistas Botafogo.ecproj` — projeto do EffectCraft com as comps de referência ("LT Nome - Compacto", "QR - Compacto", "Engajamento - … - Compacto").
- `identidade visual/`, `referencias/` — marca e imagens de referência.

## Design
- Cores: marinho `#0F2A4A`, azul `#4FA3E0`, branco. Fonte Inter 600/700 (local, funciona sem internet).
- Grade única dos cantos: 96 px das laterais e 78 px do topo e da base. Logo e chamadas no topo; nome (esquerda) e QR (direita) na base. Não fuja dela.
- Estilo "compacto" (v1.1): 70% do tamanho original, linha de baixo em caixa alta com tracking 140, degradê escuro na base enquanto nome ou QR estão no ar.
- Curvas: entrada `cubic-bezier(0.08, 0, 0.18, 1)`, saída `cubic-bezier(0.70, 0, 0.90, 1)`.
- Painel: tema grafite neutro; azul = ação, vermelho = no ar, verde = prévia, âmbar = aviso.

## Como trabalhar
- Animações novas ou mudanças visuais: o usuário gosta de ver primeiro no EffectCraft (ao vivo, pela CLI `effectcraft-cli --bridge 9877`), revisar e só então portar para o HTML. Mostre e peça aprovação antes de portar.
- Teste no OBS de verdade quando possível (capturas com `GetSourceScreenshot`) e confira alinhamento na grade.
- Rodar o painel: `node "overlays OBS/painel/servidor.mjs"` e abrir http://localhost:3030.

## Publicar uma versão — SÓ QUANDO O USUÁRIO PEDIR
Não aumente a versão, não faça commit/tag, não gere zip nem release sem o usuário pedir explicitamente (ele junta várias mudanças numa versão).
Quando pedir:
1. `overlays OBS/versao.json` (1.x para novidades, 1.x.y para ajustes) e entrada em `overlays OBS/HISTORICO.md`.
2. `powershell -ExecutionPolicy Bypass -File "overlays OBS/pacote/gerar-pacote.ps1"` → `pacote igreja/Overlays Igreja vX.Y.zip`.
3. Commit, `git tag vX.Y`, push e `gh release create` com o zip, no repositório `adventistas-botafogo/paineltransmissao` (público).
4. O servidor lê a versão ao abrir: reinicie o painel local para mostrar o número novo.

Na igreja, atualizar = fechar o painel, extrair o zip por cima de `C:\Overlays Igreja` e abrir de novo (o painel recarrega os overlays no OBS sozinho). Overlay novo → "Instalar no OBS" em cada cena.
