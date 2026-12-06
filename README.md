# wiki-viewer

WSL 上にある複数の Markdown / Obsidian 形式の Wiki を、iPhone などから読み取り専用で閲覧するためのビューアーです。許可したファイルだけから静的サイトを生成して `127.0.0.1` で配信し、Windows ホストの Tailscale Serve 経由で閲覧します。Wiki の原本には書き込みません。

PC・WSL・ビューアーが止まっている間は閲覧できません。

## 使い方

Node.js 26（`.node-version`）が必要です。

```bash
fnm use
npm ci
cp config.example.yaml config.yaml   # 閲覧する Wiki を登録する
npm run serve                        # ビルドしてから http://127.0.0.1:8080/ で配信
```

| コマンド | 内容 |
| --- | --- |
| `node src/cli/main.ts build --config config.yaml` | 静的サイトを生成する |
| `node src/cli/main.ts serve --config config.yaml` | 生成してから配信する |
| `node src/cli/main.ts serve --config config.yaml --watch` | Wiki の変更を検知して再生成する |

`--verbose` を付けると、未解決リンクと公開しなかったファイルをすべて表示します。

設定項目は `config.example.yaml` を参照してください。`include` に一致する Markdown と、`attachments` に一致し記事から参照されている画像だけが公開されます。

## スマホから見る

Windows 側で一度だけ設定します（Funnel は使いません）。

```powershell
curl.exe -I http://localhost:8080/   # WSL のサーバーに届くことを確認
tailscale serve --bg 8080
```

`config.yaml` の `server.allowedHosts` に `<マシン名>.<tailnet>.ts.net` を追加して `serve` を再起動すると、`https://<マシン名>.<tailnet>.ts.net/` で閲覧できます。

## 開発

```bash
npm run check   # 型チェック・lint・整形・knip・テスト
```
