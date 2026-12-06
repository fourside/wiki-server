# wiki-viewer

WSL 上にある複数の Markdown / Obsidian 形式の LLM Wiki を、**読み取り専用**で閲覧するための小さなセルフホスト型ビューアーです。
Wiki の原本には一切書き込まず、許可したファイルだけから静的サイトを生成し、`127.0.0.1` で配信します。
iPhone Safari からは Windows ホストの Tailscale Serve（HTTPS、tailnet 内のみ）経由で閲覧します。

> **仕様上の制約:** PC・WSL・ビューアーのいずれかが停止している間は、スマホから閲覧できません。オフライン閲覧（PWA 等）は意図的に提供しません。

## 対象範囲

| 実装済み | 未実装（スコープ外または今後） |
| --- | --- |
| 複数 Wiki の登録（設定のみ）、Wiki 一覧・ディレクトリ・記事ページ | 編集・コメント・アップロード・LLM 操作 API |
| Markdown（GFM 表・コードフェンス・取り消し線・自動リンク）、改行は Obsidian 同様 `<br>` | シンタックスハイライト（Shiki）、Callout の装飾、Mermaid、数式 |
| `[[記事]]` `[[記事\|表示名]]` `[[記事#見出し]]` `[[#見出し]]` `![[画像.png]]`、frontmatter の `title` | ノートの埋め込み（`![[ノート]]` はリンクとして表示）、frontmatter の `aliases`・タグ |
| 相対 Markdown リンク、日本語・空白・特殊文字のファイル名 | Wiki 間リンク（意図的に無効） |
| 未解決・曖昧リンクの検出（ビルドログ＋赤い点線表示） | バックリンク、目次、見出しアンカーの存在チェック |
| 最近更新された記事（ファイル mtime 順） | グラフビュー、ユーザー管理・認可 |
| Pagefind による全文検索（日本語対応、Wiki 単位／横断の絞り込み） | |
| `serve --watch`（追加・更新・削除・リネームに追従、debounce） | |
| ダークモード（OS 追従）、モバイル向けレイアウト | |

## 必要環境

- Node.js 26（`.node-version` で固定。TypeScript を型除去でそのまま実行するため、ビルド手順はありません）
- npm（Node 同梱の 11.x。pnpm は不要）
- Linux x64（Pagefind のバイナリは npm の optional dependency として取得。インストールスクリプトは不要）

## インストール

```bash
fnm use            # .node-version を読んで Node 26 に切り替え（未導入なら fnm install）
npm ci
cp config.example.yaml config.yaml   # 編集する
```

fnm のシェル設定で `--use-on-cd` を有効にしておくと、このディレクトリに入るだけで切り替わります（例: `eval "$(fnm env --use-on-cd)"`）。

`.npmrc` で次の設定をしています。

- `ignore-scripts=true`: 依存パッケージの `postinstall` などを一切実行しない（`npm test` / `npm run` は通常どおり動く）
- `min-release-age=7`: 公開から 7 日以上経ったバージョンだけを解決する（サプライチェーン攻撃対策のクールダウン）
- `engine-strict=true`: `engines` に合わない Node ではインストールしない

## 設定

`config.example.yaml` を参照してください。要点:

- `include` は**許可リスト**です（`exclude` だけに頼らない）。`.git` `.obsidian` `.env` など `.` で始まるファイル・ディレクトリは、設定に関係なく読みません。
- 添付ファイルは `attachments` の glob に一致する画像（png / jpg / jpeg / gif / webp / avif）で、かつ公開記事から参照されているものだけをコピーします（既定は添付なし）。SVG・HTML・PDF は公開できません。
- `search: true` の Wiki だけが検索インデックスに入ります（既定は `false`）。
- ファイル名・ディレクトリ名に `#` または `?` を含むものは URL のパスにできないため公開しません（`--verbose` で `name contains # or ?` と表示）。Obsidian のリンク記法でも `#` は使えず、Windows では `?` がファイル名に使えないため、通常の Vault では発生しません。
- `outputDir` は専用ディレクトリにしてください。Wiki と重なる場合や、本ツール以外が作った空でないディレクトリの場合はエラーで停止します。
- Wiki ID は `^[a-z0-9][a-z0-9-]{0,62}$`。URL は `/w/<id>/`（トップ）、`/w/<id>/a/<パス>.html`（記事）、`/w/<id>/d/<パス>/`（ディレクトリ）、`/w/<id>/f/<パス>`（添付）です。
- 設定ファイルの変更は `serve` の再起動で反映されます（watch 対象外）。

## CLI

```bash
node src/cli/main.ts build --config ./config.yaml            # 静的サイトを生成
node src/cli/main.ts serve --config ./config.yaml            # 生成してから配信
node src/cli/main.ts serve --config ./config.yaml --watch    # 変更を検知して再生成
# 共通: --verbose で全警告と除外ファイル一覧を表示
```

`npm run build` / `npm run serve` は `./config.yaml` を使うショートカットです。

- **`serve` は起動時に必ず新しくビルドし、成功した場合だけ待ち受けを開始します**（古い成果物は配信しません）。
- ビルドは `outputDir/.staging` に生成し、完成してから `outputDir/site` と差し替えます。失敗した場合は `site` に手を付けません。`build` と `serve --watch` を同じ `outputDir` で同時に動かさないでください。
- `--watch` で再ビルドに失敗した場合は、直前の成果物を配信し続けず **503 を返します**（除外設定に移したファイルが古い成果物から漏れるのを防ぐため）。次のビルドが成功すると復帰します。
- ログには件数・相対パス・リンク先名（120 文字まで）・失敗理由のみを出し、本文は出しません。

## WSL / Windows / Tailscale Serve での利用

ネットワーク設定は自動では変更しません。以下は手動で行ってください。

1. WSL で `serve` を起動（`127.0.0.1:8080` にバインド。`0.0.0.0` にはしないでください）。
2. **Windows 側から localhost 転送を確認**します（PowerShell）:
   ```powershell
   curl.exe -I http://localhost:8080/
   ```
   - WSL2 の NAT モードでは `localhostForwarding`（既定で有効）により Windows の `localhost` が WSL に転送されます。
   - `networkingMode=mirrored` の場合はループバックが共有されます。
   - 届かない場合は `%UserProfile%\.wslconfig` の `localhostForwarding` / `networkingMode` を確認し、`wsl --shutdown` 後に再試行してください。
3. Windows の Tailscale で Serve を設定します（**Funnel は使用しない**）:
   ```powershell
   tailscale serve --bg 8080
   tailscale serve status
   ```
   `https://<マシン名>.<tailnet>.ts.net/` → `http://127.0.0.1:8080` になります。
4. `config.yaml` の `server.allowedHosts` に `<マシン名>.<tailnet>.ts.net` を追加して `serve` を再起動します。未登録の Host ヘッダーは 421 で拒否され、ログに `rejected request with Host "..."` と出ます（DNS リバインディング対策）。
5. Tailscale の ACL / Grants で、閲覧する端末からこのマシンの 443 番だけを許可することを推奨します。アクセス制御はビューアーではなく Tailscale の責務です。

ルーターのポート開放や一般公開はしないでください。停止は `tailscale serve reset` です。

## 開発・テスト

```bash
npm run typecheck   # tsc（型チェックのみ）
npm test            # node:test（ユニット＋ビルド＋HTTP 統合テスト）
npm run lint        # oxlint
npm run fmt         # oxfmt で整形（Markdown と fixture の Wiki は対象外）
npm run knip        # 未使用のファイル・export・依存関係の検出
npm run check       # 型チェック・lint・整形チェック・knip・テストをまとめて実行
node src/cli/main.ts build --config tests/fixtures/config.yaml   # fixture で手動確認（出力: dist-fixture/）
```

### CI

`.github/workflows/ci.yml` が push（main）と pull request で `npm ci` と `npm run check` を実行します。Node のバージョンは `.node-version` から取得します。使用する action は `gh actions-lock` でコミット SHA に固定し、`.github/workflows/actions.lock` に記録しています。`.github/workflows/` 以下（ロックファイルを含む）が変わった push / pull request では、`verify-actions-lock.yml` がロックファイルとワークフローの整合性、および固定した SHA が上流のタグと一致することを検証します。action を追加・更新したら次を実行してください。

```bash
gh actions-lock            # 固定とロックファイルの更新
gh actions-lock --verify   # 検証のみ（CI と同じ確認）
```

`tests/fixtures/wikis/` には合成した 3 つの Wiki（日本語名、同名記事、曖昧リンク、悪意のあるタイトル・ファイル名・生 HTML、除外ディレクトリ、SVG 等）があります。シンボリックリンクはテスト時に一時コピーへ作成します。

## 設計判断

| 項目 | 採用 | 理由・代替案 |
| --- | --- | --- |
| 方式 | 静的生成＋ローカル配信 | 一人で数百〜数千記事規模なら全再生成でも数百 ms 程度。DB や動的サーバーは不要。 |
| Markdown | markdown-it 15 | `html: false` で生 HTML を確実に無効化でき、プラグイン追加も小さい。依存 6 個。remark/unified 系は柔軟だが推移的依存が多く、HTML のサニタイズに rehype-sanitize が追加で必要。 |
| Obsidian 記法 | 自作の小さな inline rule（約 40 行）＋解決器 | obsidian-export は Rust 製 CLI の導入と中間ファイルが必要で、リンク解決の責務が二重になる。既存の markdown-it wikilink プラグインは保守が止まっているものが多い。 |
| Quartz | 不採用 | Obsidian 互換性は高いが、Wiki 単位の名前空間や配信対象の許可リスト、CSP（インラインスクリプト）への対応で手を入れる量が多い。実データが Obsidian 固有機能（Callout、埋め込み、Dataview 等）を多用している場合は再検討の余地あり。 |
| 検索 | Pagefind 1.6（Node API） | 静的、日本語分かち書き対応、フィルタで Wiki 単位の絞り込み。インデックスはメモリ上の HTML から作るため公開記事以外は入らない。WASM 用に CSP `'wasm-unsafe-eval'` が必要（それ以外は `'self'` のみ）。 |
| 配信 | node:http＋sirv | sirv は起動時のファイル一覧に存在するものしか返さず、ディレクトリ一覧もない。セキュリティヘッダー、Host 検証、GET/HEAD 制限は自前の薄い層で付与。 |
| 変更検知 | chokidar 6 | 依存 1 個。WSL の ext4 上は inotify で動作。`/mnt/c` は `watchPolling: true` が必要。 |
| 設定・frontmatter | yaml＋zod | どちらも依存なし。未知のキーはエラー（タイプミスで除外設定が効かない事故を防ぐ）。 |
| glob | `path.matchesGlob`（Node 標準） | 追加依存なし。`**` はドットファイルに一致しない。 |

本番依存は 6 パッケージ。開発依存は typescript、@types/node、oxlint、oxfmt、knip の 5 つです。

### 処理の流れ

Wiki をデータとしてモデル化し、ファイルの読み書き以外はすべてそのモデルに対する純粋関数です。モデルは作成後に変更しません。

```text
loadWiki (src/core/wiki.ts)        許可されたファイルを読み、Wiki モデルを作る（唯一の読み込み）
  Wiki { config, articles[], attachmentCandidates[], skipped[] }
  Article { rel, href, title, mtimeMs, frontmatter, doc: { tokens, links: LinkRef[] } }
linkResolver(wiki)(article)(ref)   リンク参照を ResolvedLink（ok / missing / ambiguous）に解決する関数
publishedAttachments / diagnostics / dirTree
                                   公開する添付・警告・ディレクトリツリーをモデルから導く
planSite (src/build/build.ts)      出力ファイル一覧（page / attachment）をデータとして作る
build                              一覧を書き出し、検索インデックスを作り、site/ と差し替える
```

描画（`renderDocument(doc, linkTo)`）は解決関数を受け取って HTML を返すだけで、判断も状態変更もしません。

### リンク解決の規則

Wiki 内のファイル一覧（メモリ上）だけを対象にし、ファイルシステムには触れません。

1. `./` `../` で始まる場合、または Markdown リンクの場合はリンク元からの相対パス
2. Wiki ルートからのパス
3. `/` を含まない場合はファイル名（一意なら採用。複数ある場合はリンク元と同じディレクトリに 1 つだけあればそれを採用）

比較は大文字小文字を区別せず、Unicode は NFC に正規化します。拡張子が画像なら添付ファイル、それ以外は記事として探します。一意に決まらない場合は「曖昧」として表示・報告し、先頭を勝手に選びません。Wiki ルート外へ出るパスは常に未解決です。

## セキュリティ

- 原本は読み取りのみ（`O_NOFOLLOW` で開き、実体パスが Wiki ルート内であることを再確認）。シンボリックリンクは追跡しません。
- 出力は新規ディレクトリに `wx`（既存ファイルを上書きしない）で書き込みます。
- 生 HTML は無効。`http(s)` / `mailto` 以外の URL スキームはリンクにしません。外部画像は読み込まず「[画像: …]」と表示します。テンプレートへの埋め込みはすべてエスケープ。
- 応答ヘッダー: `Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Cache-Control: no-store`（プライベートな内容をブラウザやプロキシに保存させない）。
- 外部 CDN・フォント・テレメトリーはありません。

### 残課題・既知の制約

- 同一 Wiki 内の「公開記事」と「除外ディレクトリ」以外の細かい認可はありません。閲覧者が増える場合は、URL の分離や検索フィルタはアクセス制御にならないことに注意してください。
- スキャンと読み込みの間にディレクトリ構成が悪意をもって差し替えられる競合は、`realpath` の確認と `O_NOFOLLOW` で緩和していますが、完全には排除していません（Wiki を書き換える主体を信頼できない場合）。
- Tailscale Serve が転送する Host ヘッダーの値は環境で確認してください（上記 4.）。
- 実機の iPhone Safari では未確認です。Chromium の iPhone 13 エミュレーション（390×844）で、横スクロールが出ないこと・ダークモード・検索を確認しています。
- 最近更新された記事はファイルの mtime 順です（LLM が frontmatter の日付を更新するとは限らないため）。`git checkout` などで mtime が揃うと順序の意味が薄れます。
- 再ビルドは常に全体を作り直します。数万記事規模になったら差分ビルドを検討してください。

## トラブルシューティング

| 症状 | 対処 |
| --- | --- |
| `outputDir ... overlaps wiki` | 出力先を Wiki の外の専用ディレクトリにする |
| `outputDir ... is not empty and was not created by wiki-viewer` | 空のディレクトリか新しいパスを指定する |
| スマホで 421 Misdirected Request | サーバーログの `rejected request with Host` の値を `server.allowedHosts` に追加 |
| スマホで 503 | `--watch` の再ビルドが失敗中。ログを確認し、原因を直すと自動復帰 |
| リンクが赤い点線 | 未解決または曖昧。`build --verbose` で一覧を確認し、パス付きリンク（`[[dir/記事]]`）にする |
| 画像が表示されない | `attachments` の glob と拡張子（png/jpg/jpeg/gif/webp/avif）を確認（既定では添付は公開されない） |
| `/mnt/c` 上の Wiki で watch が反応しない | `watchPolling: true` |
| Windows から `localhost:8080` に届かない | `.wslconfig` の `localhostForwarding` / `networkingMode` を確認し `wsl --shutdown` |
