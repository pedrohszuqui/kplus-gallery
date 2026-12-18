# Galeria de Livros Kindle+

Aplicativo multiplataforma (**Windows**, **Android** e **Web**) para organizar sua biblioteca pessoal de livros e fanfics com sincronização em tempo real na nuvem via **Firebase Spark (gratuito)**.

## Recursos

- **Visualização Galeria e Por Série:** grade responsiva com paginação, busca instantânea, filtros por autor, série/fandom, status, favoritos, capa e fanfics.
- **Busca automática de livros (Windows & Android):** pesquisa e extração de metadados e capas do **Goodreads** e **Amazon** (`.com` e `.com.br`), além de descoberta de próximo volume da série e mais livros do mesmo autor.
- **Suporte a Fanfics (Scribble Hub & AO3):** adição direta via busca ou URL do **Scribble Hub** e **Archive of Our Own (AO3)**, com rastreador de progresso por capítulo (`Cap. X / Y`, barra de progresso e botão rápido `+1 Cap`).
- **Sincronização na nuvem (Firebase Spark):** cada conta começa do zero com dados isolados por usuário (`users/{uid}/library/*`), cache offline em IndexedDB e backup/importação JSON.
- **Verificação de atualizações:** botão de versão no app para verificar novos releases no GitHub Releases (atualização automática no Windows e download direto do APK no Android).
- **Tema claro e escuro:** segue a preferência do sistema com alternância manual.

## Estrutura do projeto

```text
├── app/                     # App desktop (Windows) e mobile (Android) em Tauri v2 + Vite
│   ├── index.html
│   ├── src/                 # Frontend (HTML/CSS/JS + Firebase Spark Sync)
│   └── src-tauri/           # Backend Rust (scraper Goodreads/Amazon/ScribbleHub/AO3, storage local e updater)
├── firebase-cloud/          # Versão Web (Firebase Hosting + Cloud Firestore)
│   ├── firebase.json
│   ├── firestore.rules      # Regras de isolamento estrito por usuário
│   ├── README-FIREBASE.md   # Guia de configuração do Firebase Spark
│   └── public/
│       └── index.html       # Compilado localmente via scripts/build_cloud.py
└── scripts/
    ├── template_cloud.html  # Template da versão Web
    └── build_cloud.py       # Compila localmente firebase-cloud/public/index.html
```

## Build local

### Versão Web (Firebase Hosting)
```powershell
python scripts/build_cloud.py
```

### App Desktop (Windows) e Mobile (Android)
```powershell
cd app
npm install
npm run build
npx tauri build --no-bundle
npx tauri android build --apk --target aarch64
```
