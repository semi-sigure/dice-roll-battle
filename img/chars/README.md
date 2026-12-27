# フサっ子の画像

ゲームのキャラ「フサっ子」の素材。タイプ名は `src/shared/field.js` の `TYPES` のキー(`allround` / `ice` / `ghost` / `magnet` / `iron`)と同じ。

| ファイル | 大きさ | 使い道 |
|---|---|---|
| `portrait_<タイプ>.webp` | 512×512 透過 | タイプ選択・結果画面の立ち絵 |
| `icon_<タイプ>.webp` | 256×256 透過(丸) | 対戦中の四隅、ロビー、タイプ選択ボタン |
| `cloth_<タイプ>.webp` | 512×256 横につながる | 3Dの頭巾とマントの生地。左半分が本人の左側(+x) |
| `cape_ghost.webp` | 512×256 透過 | ゴーストのマントだけ、すそがギザギザ(`alphaTest: 0.5`) |
| `matcap_silver.webp` / `matcap_iron.webp` | 256×256 | マグネットとアイアンの金属の房(`MeshMatcapMaterial`) |
| `face_<表情>.webp` | 512×512 透過 | 3Dの顔に貼る表情。全タイプ共通 |

表情: `normal` 普段のにやり顔 / `blink` まばたき / `effort` 持ち上げ・投げ / `happy` 消したとき・勝ち / `stun` 気絶 / `sad` 脱落・負け

オールラウンド・アイス・ゴーストの房は、画像なしで単色(色は `tools/fusakko-preview.html` の `LOOK`)。

3Dに貼った見え方は、リポジトリの直下で `npx serve` を動かし `/tools/fusakko-preview.html` で確認できる(ゲームのサーバーからは開けない)(`?view=faces` 表情、`?view=game` 実際の大きさ)。
