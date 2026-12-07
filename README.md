# FlyPerf — フライトシミュレーター用 EFB パフォーマンス計算スイート

iPad のホーム画面に追加して使う PWA（Progressive Web App）です。
タブレット EFB のパフォーマンスアプリのように、機能ごとに **独立した 5 つのアプリ** に分かれています。

| アプリ | パス | 内容 |
|---|---|---|
| **TO PERF** | `/takeoff/` | 離陸性能：V1/VR/V2、FLEX 温度、最適 CONF、TORA/TODA/ASDA 必要距離とマージン、性能制限 MTOW、THS トリム |
| **LDG PERF** | `/landing/` | 着陸性能：VLS/VAPP、DISPATCH（RLD）と IN-FLIGHT（LD×1.15）、オートブレーキ/リバース別距離表、故障時補正 |
| **W&B** | `/wb/` | 重量重心：ゾーン別旅客・貨物室別搭載、ZFW/TOW/LAW と %MAC、CG エンベロープ図、アンダーロード、ロードシート |
| **LOADSHEET** | `/loadsheet/` | ロードシート：W&B / SimBrief から取り込み、PRELIMINARY → FINAL 発行、LMC（ラストミニットチェンジ）と LMC 制限、エディション管理、機長アクノリッジ |
| **IN-FLIGHT** | `/inflight/` | 飛行中性能：OPT / MAX FL（バフェット 1.3G・推力・認定高度）、LRC / MRC、燃料流量・比航続距離、距離に対する燃料/時間、ホールディング、エンジン故障時のドリフトダウンとグロス/ネット上限高度 |

ルート `/` はポータル（各アプリへのリンクと使い方）です。

> ⚠ **FOR FLIGHT SIMULATION USE ONLY** — 計算は公開情報をもとにした簡易物理モデルによる近似値です。
> メーカーの認定データではなく、実機の運航には使用できません。

## 対応機種（近似モデル）

A320neo / A330-300 / A350-1041 / B777-300ER / B787-9
（SimBrief の機種コード A321・A339・A359・B77L・B788・B78X などは近い機種に割り当て）

ボーイング機は FLAPS / ASSUMED TEMP / DERATE (TO, TO1, TO2) / STAB TRIM / VREF / AUTOBRAKE 1–4・MAX AUTO の表記で表示します。

## 主な機能

- **オフライン動作**：Service Worker で全ファイルと空港 DB をキャッシュ
- **空港・滑走路 DB**：約 4,300 空港（OurAirports, Public Domain）。滑走路選択で TORA/LDA・標高・方位・勾配を自動入力
- **ユーザー滑走路**（★ SAVE RWY）：インターセクションや DB にない滑走路を保存
- **METAR**：オンライン取得（aviationweather.gov / VATSIM）または貼り付けでデコード → 風・気温・QNH を自動入力、降水があれば WET を提案
- **滑走路状態**：DRY / WET / SLIPPERY WET / 水・スラッシュ・湿雪・乾雪（深さ）/ 圧雪 / 氷 → RWYCC を自動判定、最大横風も RWYCC 別に判定
- **SimBrief 連携**：⚙ 設定でユーザー名（または Pilot ID）を入れると最新 OFP から空港・滑走路・重量・燃料・METAR を取り込み
- **フライトデータ同期**：便名・空港・滑走路・METAR・重量・旅客/貨物/燃料・巡航高度などを全アプリ共通の「フライトデータ」（フィールド単位のタイムスタンプ付き）として同期
  - 統合アプリ「FlyPerf」（ポータルをホーム画面に追加）とブラウザでは自動・リアルタイムで同期
  - 個別に追加したホーム画面アプリは iOS の仕様で保存領域が分かれるため、SimBrief（同じ OFP を各アプリで読み込み、起動時の自動取得あり）または ⇅ SYNC の SYNC コード（コピー → 貼り付け）で同期
- **SimBrief 連携**：⚙ 設定でユーザー名 / Pilot ID を登録 → SIMBRIEF ボタン（または起動時の自動取得）で機種・便名・機体記号・空港・計画滑走路・METAR・重量・旅客/貨物・燃料・巡航高度・距離・平均風・ISA 偏差を全アプリへ反映。新しい OFP では LOADSHEET はエディション 1 から開始
- **EFB 風テンキー**：数値入力は画面上のテンキー（iPad のキーボードが出ない）。外付けキーボードも可
- **単位切替**：kg/lb、m/ft、hPa/inHg

## iPad への導入

1. このリポジトリを GitHub Pages などの HTTPS ホスティングで公開（下記）
2. iPad の Safari で `https://<ユーザー名>.github.io/flyperf/takeoff/` などを開く
3. 共有ボタン →「ホーム画面に追加」
4. `landing/`・`wb/`・`loadsheet/`・`inflight/` も同様に追加すると、5 つのアプリアイコンになります

**統合アプリ（おすすめ）**：`https://<ユーザー名>.github.io/flyperf/`（ポータル）をホーム画面に追加すると、1 つのアイコンで 5 つのアプリを使え（左上 ▦ で切替）、フライトデータが自動で同期されます。起動するとアプリ選択のホーム画面（FLYPERF APPS ＋ 現在のフライト）が開きます。個別アプリと併用もできます。

### GitHub Pages での公開

`.github/workflows/pages.yml` が `main` への push でテスト → デプロイします。

1. このブランチを `main` にマージ
2. リポジトリの **Settings → Pages → Build and deployment → Source** を **GitHub Actions** に設定
3. Actions の実行完了後、`https://<owner>.github.io/flyperf/` で公開されます

ビルド工程は不要（素の HTML/CSS/ES Modules）なので、Netlify・Cloudflare Pages など任意の静的ホスティングでもそのまま動きます。

## ローカルでの確認

```bash
python3 -m http.server 8000   # → http://localhost:8000/
node tests/run.mjs            # 計算エンジンのテスト
```

## 構成

```
index.html               ポータル（統合アプリ FlyPerf：manifest.webmanifest / sw.js）
shared/js/launcher.js    統合アプリのホーム画面（アプリ選択）
takeoff/ landing/ wb/ loadsheet/ inflight/
                         各アプリ（index.html, app.js, manifest, sw.js, icons）
shared/js/               共通モジュール
  perf-takeoff.js        離陸性能エンジン（地上加速の数値積分、OEI 継続/RTO、バランス V1、FLEX 探索）
  perf-landing.js        着陸性能エンジン（空中距離＋制動の数値積分、オートブレーキ、故障リスト）
  wb.js                  重量重心エンジン
  loadsheet.js           ロードシート（LMC・エディション・AHM 形式出力）
  perf-inflight.js       飛行中性能エンジン（巡航・ホールディング・エンジン故障）
  flight.js              アプリ間で共有するフライトデータと同期（SimBrief・SYNC コード）
  aircraft.js            機種データ（重量・推力・空力・W&B ジオメトリ・エンベロープ）
  rwycond.js             滑走路状態・RWYCC・制動摩擦モデル
  airports.js metar.js simbrief.js ui.js shell.js svg.js sw-core.js
shared/data/airports.json  空港・滑走路 DB（tools/build_airports.py で再生成）
tools/                   DB・アイコン生成スクリプト
tests/run.mjs            エンジンのテスト
```

### 計算モデルの概要

- **離陸**：推力（フラットレート・気圧/温度・速度ラプス、ブリード補正）、抗力・揚力（地面効果）、転がり抵抗、汚染物質による抵抗を時間積分。AEO 距離×1.15、OEI 継続離陸（DRY 35 ft / WET 15 ft）、加速停止（2 秒分の距離、WET/汚染時はリバース考慮）を V1 ごとに計算しマージン最大の V1 を選択。第 2 セグメント勾配 2.4 %、タイヤ速度も判定。FLEX は推力減少 25 % 以内・TMAX FLEX 以下で二分探索。
- **着陸**：50 ft から接地までの空中距離＋遷移＋制動を積分。風は 50 % 向かい風 / 150 % 追い風で補正。DISPATCH は DRY 実距離 / 0.6（WET ×1.15、汚染時は 1.15×実距離と比較）、IN-FLIGHT は運用距離 ×1.15（故障時は追加係数）。
- **W&B**：モーメント・アーム法、燃料は翼タンク優先搭載・センタータンク優先消費。
- **ロードシート**：W&B エンジンで LMC 前後を計算。LMC 重量の合計（絶対値）が機種ごとの制限（A320neo 500 kg、ワイドボディ 1,500〜2,000 kg）を超えると新エディションが必要。
- **飛行中性能**：クリーン形態の抗力ポーラ（揚力依存の造波抵抗を含む）、高度・マッハによる推力ラプス、TSFC モデル。OPT FL は比航続距離最大、MAX FL はバフェット 1.3G・残余上昇率 300 fpm・認定高度の最小値。LRC は MRC の 99 % 比航続距離となる最大マッハ。エンジン故障時は MCT・最小抗力速度でのグロス上限高度、ネットは勾配 1.1 %（双発）を差し引いて算出。

数値は各機種の公表値（MTOW・推力・翼面積など）から調整した近似値です。機種データは `shared/js/aircraft.js` で調整できます。

## データ・商標

- 空港・滑走路データ：[OurAirports](https://ourairports.com/data/)（Public Domain）
- Airbus・Boeing および各機種名は各社の商標です。本プロジェクトは各社とは無関係の非公式ツールです。
