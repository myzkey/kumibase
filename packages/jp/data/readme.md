# 祝日の一次データ

出典：[内閣府「国民の祝日について」](https://www8.cao.go.jp/chosei/shukujitsu/gaiyou.html)の[CSV](https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv)。2026年12月2日に直接取得したShift_JIS原本を `national-holidays.csv` に保存する。取得URL・ハッシュは `national-holidays-source.json` に記録する。

利用条件：[内閣府ホームページ利用規約](https://www.cao.go.jp/notice/rule.html)、[公共データ利用規約 第1.0版](https://www.digital.go.jp/resources/open_data/public_data_license_v1.0)。生成した暦年索引は、このCSVをKumibaseが加工したもので、内閣府が提供・承認するソフトウェアではない。

`node tools/data/generate-holidays.mjs` で索引を再生成し、`--check` を付けて固定原本と生成物の一致を検査する。ネットワークアクセスは行わない。更新時は公式CSVを改めて取得し、取得日とSHA-256も更新する。法定休日は会社ごとの設定であり、この祝日データから自動的に法定休日と判断しない。
