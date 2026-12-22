# Trecheiro

App Android para retorno de NCs em rodovias, 100% offline.

- **PDF**: lê o "Relatório de Conservação de Rotina" (pdf.js) com os dados e a foto de cada NC e confere o que faltou.
- **Planilha**: carrega as NCs em aberto (.xls, .xlsx, .csv) e mostra as que estão a até 500 m.
- **HTML**: continua abrindo o HTML de vistoria gerado no Gemini.
- **Voz**: avisa a 1 km e a 200 m das NCs de retorno, e a 500 m das NCs em aberto.

A lógica fica em `app/src/main/assets/trecheiro.js` e a tela em `index.html`.
`malha_sp.json` vem do Sistema Rodoviário Estadual do DER-SP (dados abertos, CC BY 4.0), com o km ajustado pelos marcos da ARTESP (dados abertos).

Cada envio para `main` compila o APK e guarda o mais recente no ramo `apk`.
