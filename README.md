# wiki-viewer

複数の Markdown / Obsidian 形式の Wiki を、読み取り専用で閲覧するためのビューアーです。設定で許可したファイルだけから静的サイトを生成し、ローカルの HTTP サーバーで配信します。Wiki の原本には書き込みません。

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

## 開発

```bash
npm run check   # 型チェック・lint・整形・knip・テスト
```
