# Vistoria Trecho (Android APK)

Aplicativo Android nativo (`Kotlin` + `WebView` + `PdfRenderer` + `TextToSpeech` + GPS nativo) para abrir qualquer PDF de NCs antes de sair pro trecho e usar no celular **100% offline**, sem o bloqueio de GPS que o Chrome impõe a arquivos `file://`.

## O que o app faz
- **Carrega qualquer PDF direto do celular** (botão **PDF** ou via *"Abrir com → Vistoria Trecho"*).
- **Renderiza as páginas offline** usando o `PdfRenderer` nativo do Android e salva o último PDF localmente (pode fechar e reabrir o app na rodovia sem perder nada).
- **GPS e alerta de voz nativos** (com permissão real de localização do Android e `FLAG_KEEP_SCREEN_ON` para a tela não apagar dirigindo).
- **Marcação rápida** (*Reparada*, *Não Reparada*, *Obs / Parcial*), campos de *Rodovia*, *KM*, *Sentido*, anotação e gravação automática da coordenada GPS na NC.
- **Lista filtrável + Relatório compartilhável** direto para o WhatsApp ou e-mail.

## Como gerar o arquivo `.apk` em 2 minutos (sem instalar Android Studio)
1. Crie um repositório novo no seu GitHub (pode ser privado), por exemplo `vistoria-trecho-apk`.
2. Suba todos os arquivos deste `.zip` (incluindo a pasta `.github/workflows/build-apk.yml`).
3. No GitHub, abra a aba **Actions**.
4. O workflow **Compilar APK Vistoria Trecho** vai rodar automaticamente (ou clique em **Run workflow**).
5. Quando terminar (cerca de 2–3 minutos), clique no resultado e baixe **VistoriaTrecho-APK** (`app-debug.apk`).
6. Mande o `.apk` para o celular e instale.
