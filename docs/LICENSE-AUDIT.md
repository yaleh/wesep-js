# 第三方许可审计（WeSep / ECAPA / VoxCeleb1）

- 状态: 已完成逐项核实（含 1 项发布阻塞）
- 复核日期: 2026-12-22
- 审计对象: `wesep-js` 运行时库及其模型导出链的上游组件
- 生成方式: `python3 tools/export/license_check.py --report docs/LICENSE-AUDIT.md`
- 校验方式: `python3 tools/export/license_check.py --verify`
- 发布门: `python3 tools/export/license_check.py --gate`

## 范围与方法

逐项取得 WeSep 源码、ECAPA speaker encoder 上游、VoxCeleb1 checkpoint 的许可证/条款原文，保存于 `third_party/licenses/`，并记录原文 URL、原文 SHA-256、复核日期与结论。

- **不默认继承**：WeSep、WeSpeaker/ECAPA、VoxCeleb1 checkpoint 分别核实；ECAPA 的许可不继承 WeSep；checkpoint 的许可不继承 WeSep 仓库的 Apache-2.0。
- **不以模型卡口述代替原文**：ModelScope 数据集卡 frontmatter 的 `license: Apache License 2.0` 仅作为发布方声明记录，归档内没有 LICENSE 原文，因此该组件判 `unconfirmed`。
- **原文取得日期**: 2026-12-22。

原文取得与缺口证据：

- WeSep 固定 revision `4c899c49c300a83f9cfd0d06a4acde7894abae0c` 树内无 LICENSE（`git ls-tree -r --name-only 4c899c49… | grep -iE 'licen|notice'` 无输出）；LICENSE 原文取自默认分支 `master` commit `f628dfb5cc7b3839bb0e7502fde51d23d9d2dd25`。
- WeSpeaker 固定 revision `58071902625ae6b072befda2932a38e9b38d5f26` 的 LICENSE 为 Apache-2.0；`wespeaker/models/ecapa_tdnn.py` 文件头亦为 Apache-2.0。
- checkpoint 归档 `tar tzvf bsrnn_ecapa_vox1.tar.gz` 仅列出 `./avg_model.pt` 与 `./config.yaml`；ModelScope 数据集文件列表仅 `.gitattributes`、`README.md`、`bsrnn_ecapa_vox1.tar.gz`，没有 LICENSE 文件。
- VoxCeleb1 条款存在两个上游表述：VGG 官方页仅 metadata CC BY-SA 4.0 且音频下架；KAIST 镜像称研究用途 CC BY 4.0。两者均未授予 checkpoint 权重的再分发许可。

## 组件总表

| 组件 | 版本 / revision | 许可证 | 原文路径 | 原文 SHA-256 | 状态 |
| --- | --- | --- | --- | --- | --- |
| WeSep | wesep_2024 @ 4c899c49c300a83f9cfd0d06a4acde7894abae0c | Apache-2.0 | `third_party/licenses/wesep-LICENSE.txt` | `b43ecd386de1bca9ecc2c6a565ade5271d6fb4498669687875696bc37c119d05` | confirmed |
| ECAPA-TDNN speaker encoder (WeSpeaker) | wenet-e2e/wespeaker @ 58071902625ae6b072befda2932a38e9b38d5f26 | Apache-2.0 | `third_party/licenses/wespeaker-LICENSE.txt` | `c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4` | confirmed |
| VoxCeleb1 checkpoint (WeSep bsrnn_ecapa_vox1) | bsrnn_ecapa_vox1.tar.gz（ModelScope dataset revision b77ec86561b647a08717d4c27c9e0c971d694252）；avg_model.pt sha256=3d0502171eab31b7cf25835f35d1969b415bb95f2ac52e2c5e2a743ebd8f90e5；config.yaml sha256=3bd99d6029a837f9db4a6e57e2cd7bf2f9af226dc3be95ae9862d34af628530d | Unconfirmed — 数据集卡仅声明 'Apache License 2.0'，归档内无 LICENSE 原文；上游 VoxCeleb1 条款：KAIST 镜像为研究用途 CC BY 4.0，VGG 官方页仅 metadata CC BY-SA 4.0 且音频已下架 | `third_party/licenses/voxceleb1-checkpoint-modelscope-README.md`<br>`third_party/licenses/voxceleb1-dataset-terms.txt` | `adfb9524d65461f7a45006310fbb525034303859b020f8c9a6b7746239b8161f`<br>`fd0cb482fa26fb5216278cc508bb91c60db3f9e083c3ee1c64b7114c7013f553` | **unconfirmed (BLOCKED)** |

## 逐项记录

### 1. WeSep

- 版本 / revision: wesep_2024 @ 4c899c49c300a83f9cfd0d06a4acde7894abae0c
- 许可证: Apache-2.0
- 来源: https://github.com/wenet-e2e/wesep/tree/wesep_2024
- 原文 URL: https://raw.githubusercontent.com/wenet-e2e/wesep/f628dfb5cc7b3839bb0e7502fde51d23d9d2dd25/LICENSE (Apache License 2.0 原文（WeSep 仓库默认分支 master）)
- 原文路径: `third_party/licenses/wesep-LICENSE.txt`
- 原文 SHA-256: `b43ecd386de1bca9ecc2c6a565ade5271d6fb4498669687875696bc37c119d05`
- 复核日期: 2026-12-22
- 状态: `confirmed`
- 备注: 固定 revision 4c899c49c300a83f9cfd0d06a4acde7894abae0c（wesep_2024 分支）。该 revision 的树内没有 LICENSE 文件（git ls-tree -r --name-only 4c899c49c300a83f9cfd0d06a4acde7894abae0c | grep -iE 'licen|notice' 无输出）；原文取自同一仓库默认分支 master 的 LICENSE（commit f628dfb5cc7b3839bb0e7502fde51d23d9d2dd25），为 Apache-2.0。npm 包不包含 WeSep 源码或权重，此 revision 与默认分支的差异不构成代码再分发阻塞；升级 revision 时须重新核对。

### 2. ECAPA-TDNN speaker encoder (WeSpeaker)

- 版本 / revision: wenet-e2e/wespeaker @ 58071902625ae6b072befda2932a38e9b38d5f26
- 许可证: Apache-2.0
- 来源: https://github.com/wenet-e2e/wespeaker/tree/58071902625ae6b072befda2932a38e9b38d5f26
- 原文 URL: https://raw.githubusercontent.com/wenet-e2e/wespeaker/58071902625ae6b072befda2932a38e9b38d5f26/LICENSE (Apache License 2.0 原文（WeSpeaker 固定 revision）)
- 原文路径: `third_party/licenses/wespeaker-LICENSE.txt`
- 原文 SHA-256: `c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4`
- 复核日期: 2026-12-22
- 状态: `confirmed`
- 备注: ECAPA-TDNN 实现位于 wespeaker/models/ecapa_tdnn.py，文件头显式声明 Apache-2.0。该文件注明 adapted from https://github.com/lawlict/ECAPA-TDNN；后者的 master/main 均无 LICENSE（404，克隆后仅有 ecapa_tdnn.py 与 README.md），作为来源缺口记录，但固定依赖 WeSpeaker 的许可原文明确。WeSpeaker docs/pretrained.md 声明预训练模型跟随其数据集许可；本任务使用的 voxceleb_ECAPA512 预训练权重因此与 VoxCeleb 数据集条款相关，其原文与未决点记录在 VoxCeleb1 checkpoint 组件。

### 3. VoxCeleb1 checkpoint (WeSep bsrnn_ecapa_vox1)

- 版本 / revision: bsrnn_ecapa_vox1.tar.gz（ModelScope dataset revision b77ec86561b647a08717d4c27c9e0c971d694252）；avg_model.pt sha256=3d0502171eab31b7cf25835f35d1969b415bb95f2ac52e2c5e2a743ebd8f90e5；config.yaml sha256=3bd99d6029a837f9db4a6e57e2cd7bf2f9af226dc3be95ae9862d34af628530d
- 许可证: Unconfirmed — 数据集卡仅声明 'Apache License 2.0'，归档内无 LICENSE 原文；上游 VoxCeleb1 条款：KAIST 镜像为研究用途 CC BY 4.0，VGG 官方页仅 metadata CC BY-SA 4.0 且音频已下架
- 来源: https://www.modelscope.cn/datasets/wenet/wesep_pretrained_models
- 原文 URL: https://www.modelscope.cn/datasets/wenet/wesep_pretrained_models/resolve/master/README.md (checkpoint 发布方数据集卡（license 声明，非许可证原文）)
- 原文路径: `third_party/licenses/voxceleb1-checkpoint-modelscope-README.md`
- 原文 SHA-256: `adfb9524d65461f7a45006310fbb525034303859b020f8c9a6b7746239b8161f`
- 原文 URL: https://www.robots.ox.ac.uk/~vgg/data/voxceleb/vox1.html (上游 VoxCeleb1 terms / license 原文快照（VGG + KAIST）)
- 原文路径: `third_party/licenses/voxceleb1-dataset-terms.txt`
- 原文 SHA-256: `fd0cb482fa26fb5216278cc508bb91c60db3f9e083c3ee1c64b7114c7013f553`
- 复核日期: 2026-12-22
- 状态: `unconfirmed`
- 备注: checkpoint 由 WeSep 2024 CLI 从 ModelScope 数据集 wenet/wesep_pretrained_models 下载（见 wesep/cli/hub.py 的 Hub.ModelURLs）；归档 tar 仅含 ./avg_model.pt 与 ./config.yaml，无 LICENSE；config.yaml 显示训练数据为 train-vox1、spk_model_init=./wespeaker_models/voxceleb_ECAPA512/avg_model.pt。数据集卡 README 的 license 声明仅作为发布方声明记录，不当作原文；ModelScope 数据集文件列表只有 .gitattributes、README.md、bsrnn_ecapa_vox1.tar.gz。npm 包只含加载与校验代码、不含权重；但本任务 DoD 要求任一组件许可无法确认时阻止 B6 发布。
- 审计阻塞: 出版方仅在 ModelScope 数据集卡 frontmatter 声明 license: Apache License 2.0，数据集与 checkpoint 归档内均无 LICENSE 原文；上游 VoxCeleb1 仅在研究/署名条件下提供（两处官方表述不一致），且 VGG 页面已下架音频。该组件仍为 `unconfirmed`；项目所有者后续以单独的风险接受记录授权发布，不把本行或组件状态改写为 `confirmed`。

## 发布门

`release_blocked: true`

阻塞项：

- `voxceleb1-checkpoint`: 审计状态 `unconfirmed`。出版方仅在 ModelScope 数据集卡 frontmatter 声明 license: Apache License 2.0，数据集与 checkpoint 归档内均无 LICENSE 原文；上游 VoxCeleb1 仅在研究/署名条件下提供（两处官方表述不一致），且 VGG 页面已下架音频。

原始审计结论仍是 `release_blocked: true`，VoxCeleb1 checkpoint 组件继续保持 `unconfirmed`；本记录不把它改写为许可证已确认。

### 人工风险接受（2026-12-22）

项目所有者 **Yale Huang** 已明确批准以下发布范围：npm runtime package code 与公开 Hugging Face 模型包权重。对权重的发布依据按 VoxCeleb1 CC BY 4.0 署名措辞处理；项目所有者同时明确接受 checkpoint 再分发许可仍未从发布方取得原文这一残余风险。该决定是 owner risk acceptance，**不是法律意见，也不是把 `voxceleb1-checkpoint` 组件状态从 `unconfirmed` 改成 `confirmed`**。

可复核记录：[`evidence/license-signoff.json`](../evidence/license-signoff.json)。`python3 tools/export/license_check.py --gate` 只有在该记录存在、签核人/范围/日期/批准决定/残余风险接受完整、且 `auditSha256` 与本文件一致时才通过；否则继续 blocked。任何本审计文件改动都必须重新签核并更新记录中的 audit SHA。

## 复核命令与可复现性

```sh
python3 tools/export/license_check.py --report docs/LICENSE-AUDIT.md
python3 tools/export/license_check.py --verify
python3 tools/export/license_check.py --gate
python3 -m pytest tools/export/tests/test_license_check.py -q
```

`--verify` 只读取仓库内的原文快照并重算 SHA-256，不联网；原文路径均为仓库相对路径，可在任意 checkout/worktree 复核。

## 审计记录（机器可读）

<!-- license-audit-json:begin -->
```json
{
  "components": [
    {
      "blocker": null,
      "key": "wesep",
      "license": "Apache-2.0",
      "name": "WeSep",
      "notes": "固定 revision 4c899c49c300a83f9cfd0d06a4acde7894abae0c（wesep_2024 分支）。该 revision 的树内没有 LICENSE 文件（git ls-tree -r --name-only 4c899c49c300a83f9cfd0d06a4acde7894abae0c | grep -iE 'licen|notice' 无输出）；原文取自同一仓库默认分支 master 的 LICENSE（commit f628dfb5cc7b3839bb0e7502fde51d23d9d2dd25），为 Apache-2.0。npm 包不包含 WeSep 源码或权重，此 revision 与默认分支的差异不构成代码再分发阻塞；升级 revision 时须重新核对。",
      "source_url": "https://github.com/wenet-e2e/wesep/tree/wesep_2024",
      "status": "confirmed",
      "texts": [
        {
          "path": "third_party/licenses/wesep-LICENSE.txt",
          "role": "Apache License 2.0 原文（WeSep 仓库默认分支 master）",
          "sha256": "b43ecd386de1bca9ecc2c6a565ade5271d6fb4498669687875696bc37c119d05",
          "url": "https://raw.githubusercontent.com/wenet-e2e/wesep/f628dfb5cc7b3839bb0e7502fde51d23d9d2dd25/LICENSE"
        }
      ],
      "version": "wesep_2024 @ 4c899c49c300a83f9cfd0d06a4acde7894abae0c"
    },
    {
      "blocker": null,
      "key": "ecapa-tdnn",
      "license": "Apache-2.0",
      "name": "ECAPA-TDNN speaker encoder (WeSpeaker)",
      "notes": "ECAPA-TDNN 实现位于 wespeaker/models/ecapa_tdnn.py，文件头显式声明 Apache-2.0。该文件注明 adapted from https://github.com/lawlict/ECAPA-TDNN；后者的 master/main 均无 LICENSE（404，克隆后仅有 ecapa_tdnn.py 与 README.md），作为来源缺口记录，但固定依赖 WeSpeaker 的许可原文明确。WeSpeaker docs/pretrained.md 声明预训练模型跟随其数据集许可；本任务使用的 voxceleb_ECAPA512 预训练权重因此与 VoxCeleb 数据集条款相关，其原文与未决点记录在 VoxCeleb1 checkpoint 组件。",
      "source_url": "https://github.com/wenet-e2e/wespeaker/tree/58071902625ae6b072befda2932a38e9b38d5f26",
      "status": "confirmed",
      "texts": [
        {
          "path": "third_party/licenses/wespeaker-LICENSE.txt",
          "role": "Apache License 2.0 原文（WeSpeaker 固定 revision）",
          "sha256": "c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4",
          "url": "https://raw.githubusercontent.com/wenet-e2e/wespeaker/58071902625ae6b072befda2932a38e9b38d5f26/LICENSE"
        }
      ],
      "version": "wenet-e2e/wespeaker @ 58071902625ae6b072befda2932a38e9b38d5f26"
    },
    {
      "blocker": "出版方仅在 ModelScope 数据集卡 frontmatter 声明 license: Apache License 2.0，数据集与 checkpoint 归档内均无 LICENSE 原文；上游 VoxCeleb1 仅在研究/署名条件下提供（两处官方表述不一致），且 VGG 页面已下架音频。权重再分发许可需人/法务裁定；在裁定前按任务 DoD 阻止 B6 发布。",
      "key": "voxceleb1-checkpoint",
      "license": "Unconfirmed — 数据集卡仅声明 'Apache License 2.0'，归档内无 LICENSE 原文；上游 VoxCeleb1 条款：KAIST 镜像为研究用途 CC BY 4.0，VGG 官方页仅 metadata CC BY-SA 4.0 且音频已下架",
      "name": "VoxCeleb1 checkpoint (WeSep bsrnn_ecapa_vox1)",
      "notes": "checkpoint 由 WeSep 2024 CLI 从 ModelScope 数据集 wenet/wesep_pretrained_models 下载（见 wesep/cli/hub.py 的 Hub.ModelURLs）；归档 tar 仅含 ./avg_model.pt 与 ./config.yaml，无 LICENSE；config.yaml 显示训练数据为 train-vox1、spk_model_init=./wespeaker_models/voxceleb_ECAPA512/avg_model.pt。数据集卡 README 的 license 声明仅作为发布方声明记录，不当作原文；ModelScope 数据集文件列表只有 .gitattributes、README.md、bsrnn_ecapa_vox1.tar.gz。npm 包只含加载与校验代码、不含权重；但本任务 DoD 要求任一组件许可无法确认时阻止 B6 发布。",
      "source_url": "https://www.modelscope.cn/datasets/wenet/wesep_pretrained_models",
      "status": "unconfirmed",
      "texts": [
        {
          "path": "third_party/licenses/voxceleb1-checkpoint-modelscope-README.md",
          "role": "checkpoint 发布方数据集卡（license 声明，非许可证原文）",
          "sha256": "adfb9524d65461f7a45006310fbb525034303859b020f8c9a6b7746239b8161f",
          "url": "https://www.modelscope.cn/datasets/wenet/wesep_pretrained_models/resolve/master/README.md"
        },
        {
          "path": "third_party/licenses/voxceleb1-dataset-terms.txt",
          "role": "上游 VoxCeleb1 terms / license 原文快照（VGG + KAIST）",
          "sha256": "fd0cb482fa26fb5216278cc508bb91c60db3f9e083c3ee1c64b7114c7013f553",
          "url": "https://www.robots.ox.ac.uk/~vgg/data/voxceleb/vox1.html"
        }
      ],
      "version": "bsrnn_ecapa_vox1.tar.gz（ModelScope dataset revision b77ec86561b647a08717d4c27c9e0c971d694252）；avg_model.pt sha256=3d0502171eab31b7cf25835f35d1969b415bb95f2ac52e2c5e2a743ebd8f90e5；config.yaml sha256=3bd99d6029a837f9db4a6e57e2cd7bf2f9af226dc3be95ae9862d34af628530d"
    }
  ],
  "release_gate": {
    "blocked": true,
    "blockers": [
      "voxceleb1-checkpoint: 出版方仅在 ModelScope 数据集卡 frontmatter 声明 license: Apache License 2.0，数据集与 checkpoint 归档内均无 LICENSE 原文；上游 VoxCeleb1 仅在研究/署名条件下提供（两处官方表述不一致），且 VGG 页面已下架音频。权重再分发许可需人/法务裁定；在裁定前按任务 DoD 阻止 B6 发布。"
    ]
  },
  "review_date": "2026-12-22",
  "schema": "license-audit/v1"
}
```
<!-- license-audit-json:end -->
