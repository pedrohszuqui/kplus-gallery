# Galeria de Livros Kindle+ — Versão Cloud Sync (Firebase Spark)

Esta versão oferece **sincronização em tempo real na nuvem**, **login por usuário**, **adição/edição de livros e fanfics**, **rastreamento de capítulos**, **status de leitura**, **favoritos**, **avaliações (1–5 estrelas)**, **hiperlinks** e **notas pessoais**, projetada para operar **100% no plano gratuito Firebase Spark (sem cartão de crédito)**.

## Por que é 100% compatível com o plano Spark?

- **Usa apenas serviços gratuitos do Spark:**
  - **Firebase Authentication** (Google + E-mail/Senha)
  - **Cloud Firestore** (1 GiB de armazenamento · 50.000 leituras/dia · 20.000 escritas/dia)
  - **Firebase Hosting** (10 GB de armazenamento · 360 MB/dia de transferência)
- **Não usa serviços pagos (Blaze):** zero Cloud Functions e zero Cloud Storage (capas são salvas como URLs HTTPS).
- **Arquitetura Delta Sync + Cache IndexedDB:**
  - Cada conta começa do zero com seus dados isolados em `users/{uid}/library/`:
    - `base_catalog` — catálogo importado opcional
    - `overrides` — edições, status, progresso de capítulos, favoritos, estrelas e notas
    - `custom_books` — livros e fanfics adicionados pela interface
    - `preferences` — visualização, ordenação e modo de exibição
  - Resultado: no máximo **4 leituras** em um carregamento frio (contra 50.000/dia do plano Spark) e **1 escrita** por alteração.

---

## Passo a passo para configurar

### 1. Criar o projeto gratuito no Firebase Console
1. Acesse [console.firebase.google.com](https://console.firebase.google.com/) e clique em **Adicionar projeto** (mantenha o plano **Spark — Gratuito**).
2. Em **Build → Authentication → Get started**, ative **Google** e/ou **E-mail/senha**.
3. Em **Build → Firestore Database → Criar banco de dados**, escolha a região mais próxima e inicie no modo **Produção**.
4. Em **Configurações do Projeto → Seus aplicativos → App da Web (`</>`)**, registre o app e copie o `firebaseConfig`.

### 2. Publicar regras e hospedagem
```powershell
cd firebase-cloud
copy .firebaserc.example .firebaserc
# Edite .firebaserc colocando o ID real do seu projeto Firebase
firebase login
firebase deploy --only firestore:rules,hosting
```

## Recompilar a versão Web localmente

```powershell
python scripts/build_cloud.py
cd firebase-cloud
firebase deploy --only hosting
```
