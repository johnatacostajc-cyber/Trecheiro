# Vistoria Trecho v2 (Android APK com Parser Real de PDF + 3 Telas)

Agora o aplicativo **NÃO apenas exibe páginas do PDF**: ele usa **PDFBox-Android (`com.tom-roush:pdfbox-android`)** para ler o texto estruturado e extrair as **fotos embutidas reais** de cada NC 100% offline no celular, montando exatamente as 3 telas do seu HTML:
1. **Direção** — Rodovia, nome do trecho, **KM em destaque**, badge de sentido, foto ampliável com status (**Reparada / Não Reparada / Obs / Parcial**), código, datas `Const | Lim`, descrição e botões **Anterior / Próx. Pend. / Próxima**.
2. **Mapa KMZ** — Mapa offline em grade escura com zoom/arraste, marcadores numerados coloridos por status, cartão inferior flutuante com miniatura e botão **Abrir**, e importação opcional de arquivo **.kmz / .kml** real.
3. **Trajeto (N)** — Lista agrupada por segmentos (`SP 322 OESTE`, `SP 322 LESTE`, etc.), filtros (**Todas / Pendentes / Reparadas / Não Reparadas**), miniatura da foto, código e status.

## Como compilar o `.apk`
1. Suba o conteúdo deste `.zip` para o seu repositório no GitHub (incluindo `.github/workflows/build-apk.yml`).
2. Abra a aba **Actions** → aguarde o workflow **Compilar APK Vistoria Trecho** finalizar.
3. Baixe o arquivo **VistoriaTrecho-APK** (`app-debug.apk`) e instale no celular.
