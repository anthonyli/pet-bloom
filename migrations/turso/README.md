# Turso 数据迁移 / Turso database migrations

## 执行

```bash
pnpm db:check    # 只检查，不修改数据库
pnpm db:migrate  # 备份 → 迁移演练 → 原子迁移
```

部署命令 `pnpm deploy:vercel` 会在构建成功后、生产域名切换前调用同一个迁移脚本。有待执行迁移时必须有已登录的 Turso CLI 和可写的本地备份目录；备份或演练失败就停止。没有待执行迁移时只核验状态，不生成重复备份。

目标固定为新加坡的 `pet-bloom`。`TURSO_CLI` 可指定 CLI 路径。脚本临时生成有效期 1 天的数据库令牌，仅保存在内存中；不接收命令行密钥，不下载 Vercel 的应用密钥。

## 新增迁移

`008-baseline.json` 是冻结的 v8 结构，不会在现有数据库执行建表；首次接管会检查结构并写入迁移历史。不要编辑已执行的迁移，校验和不一致会阻止发布。

`009-student-archive.json` 为学生归档追加可空时间列，旧数据保持在班。Migration 009 adds a nullable archive timestamp; existing students remain active.

`011-class-graduation.json` 为班级追加可空 `graduated_at`。空值表示仍在教；已有班级保持在教，不删除学生或记录。Migration 011 adds nullable `graduated_at` on classes. Null stays active, and existing rows are not deleted.

`012-class-groups.json` 新增班级小组表 `class_groups` 与成员表 `class_group_members`。已有班级和学生行不改写；没有成员记录的学生保持未分组。Migration 012 adds class group tables after graduation. Existing class and student rows stay unchanged, and students without a membership remain ungrouped.

`014-family-access.json` 新增 `family_access` 表，保存家长链接和设备会话的凭证哈希、所属学生、签发教师及过期时间。新链接的 `expires_at` 为 `Number.MAX_SAFE_INTEGER`，可反复打开，生成新链接时保留旧链接。旧版限时链接仍按原时间过期。浏览器会话有效期为 90 天，过期后可重新打开有效链接。教师停用、学生归档或删除、班级毕业或签发教师失去班级权限后，相应链接和会话失效。升级时所有学生默认未授权，教师导出的班级备份不包含这些凭证。

Migration 014 adds hashed family links and device sessions with a student, an issuing teacher and an expiration time. New links use `Number.MAX_SAFE_INTEGER` for `expires_at` and remain usable when more links are issued. Legacy links retain their original expiration dates. Browsers can reopen a valid link to start another 90-day session. Revocation, student archival or deletion, class graduation and loss of the issuer’s class access invalidate the affected links and sessions. Existing students start with no family access. Teacher exports exclude these credentials.

`015-student-family-links.json` 新增两张表。`student_family_links` 按授权哈希保存固定家长链接的随机种子。某位教师的授权删除时，关联的种子自动清除，其他教师的授权不受影响。种子应与登录凭证同等保护，不随教师备份导出。`student_family_disabled` 按学生记录停用状态，复制操作不能重新启用。删除学生时自动清除停用记录。迁移保留原有家长链接及会话。

Migration 015 adds two tables. `student_family_links` stores the seed for each stable family link by grant hash. Deleting one teacher’s grant removes its seed and preserves other teachers’ grants. Protect seeds as credentials and exclude them from teacher exports. `student_family_disabled` records disabled access per student. Copying a link cannot reactivate access. Deleting a student removes the corresponding marker. Existing links and sessions survive the migration.

未来新增字段的文件例如 `010-student-note.json`：

```json
{
  "version": 10,
  "name": "student-note",
  "kind": "expand",
  "statements": [
    "ALTER TABLE students ADD COLUMN note TEXT",
    "CREATE INDEX students_note ON students(note)"
  ]
}
```

这是文档示例，仓库当前并未执行 v9。实际新增时：

1. 按连续版本添加 JSON 文件；每个数组元素是一条无注释 SQL。
2. 更新 `lib/server/schema-version.json` 的 `current`，同步实现 `lib/server/db.ts` 中的本地 SQLite 升级，确保桌面与云端结构一致。
3. 新字段须可空，可选字面量默认值；应用应兼容已有行的空值。新表和索引不能破坏旧版业务语义，尤其注意唯一索引对旧版写入的影响。
4. 运行 `pnpm typecheck`、`pnpm test`、`pnpm deploy:check`，然后用部署命令发布。

自动流程不接受 `UPDATE`、`DELETE`、重命名、删表/字段、触发器或手动事务语句。更复杂的数据转换应设计为分阶段的兼容升级，单独实现并测试迁移逻辑，不要绕过校验直接改生产表。云端旧版本允许读取更高版本的兼容结构；发布脚本拒绝用旧迁移目录覆盖更高版本数据库。

## 数据保护与恢复

合并到 main 后的 Actions 发布会在迁移前加密上传完整备份，确认上传成功才继续；即使没有待执行迁移也备份。配置、90 天留存及解密恢复说明见 [自动生产发布](../../docs/automatic-production.md)。以下本地快照路径适用于手动发布，Actions 临时文件在任务结束时清理。

- 快照位于 `data/backups/turso/<时间-随机标识>/snapshot.db`，`manifest.json` 记录 SHA-256、版本和各表摘要。它包含所有教师账号、密码哈希、会话、班级、学生、评分、兑换和迁移元数据，不是网页中仅针对某位教师的 JSON 备份。目录权限为 `0700`，快照为 `0600`，并排除 Git/Vercel 上传。请将所需快照额外保存到受控备份存储；脚本不自动上传或清理备份。
- Turso 导出可能带 WAL；脚本通过 SQLite backup API 合并为可独立打开的 `snapshot.db`，校验完整性和外键。演练核对原有字段、行数、rowid 和完整值摘要，随后回滚演练，保留迁移前快照。
- 生产迁移在单个服务器端写事务批次中完成，使用结构/版本/历史断言阻止并发迁移，核对业务表行数和外键，最后才提交版本标记。迁移期间写入可能短暂等待。超限、约束错误或并发冲突会中止整批操作。
- 数据库提交和 Vercel 域名切换不是同一个事务。切换失败时兼容迁移保留，旧版继续使用原有数据；修复构建或网络后重新部署即可，已执行迁移不会重复执行。网络中断时先 `pnpm db:check` 确认提交结果，不自动重放或恢复旧库。
- 需要灾难恢复时，先保留当前数据库及新增数据，再校验快照 SHA-256 和 `PRAGMA integrity_check`，把快照导入**新的新加坡数据库**，验证账号和业务记录后再切换应用连接。不要直接覆盖活跃生产库，否则会丢掉快照之后产生的数据。恢复数据库名称变化时须同步更新部署目标配置和 Vercel 环境变量。

## English

Automatic main-branch releases upload an encrypted, verified backup before migration, including releases without pending DDL. See [automatic production releases](../../docs/automatic-production.md) for secrets, retention and recovery. Local snapshots described below apply to manual deployments; Actions removes temporary copies after release.

`pnpm db:check` inspects schema, migration history and pending files without database writes. `pnpm db:migrate` creates a verified full backup, rehearses the migration, then commits it atomically. The deployment script calls the same command after a successful staged build and before promotion. An authenticated Turso CLI and writable backup storage are required. Tokens expire after one day and remain in memory; application secrets are not retrieved.

The v8 baseline is adopted without recreating existing tables. Never edit applied migration files. Add contiguous `expand` JSON files, update `lib/server/schema-version.json`, and implement matching desktop SQLite migrations. Each statement must add a table, index or nullable column (with an optional literal default). Application code must handle existing null values, and indexes must remain compatible with old writes. Destructive changes and data updates are rejected; more complex transformations require a separately implemented and tested compatibility plan. The v9 example above is documentation only.

Backups live in `data/backups/turso/` and include accounts, password hashes, sessions and all business data. They are excluded from Git/Vercel, use private permissions, and should be copied to controlled backup storage when retention is required. The SQLite backup API consolidates exported WAL frames into `snapshot.db`; integrity checks and a rolled-back rehearsal verify existing values, rowids and counts. `manifest.json` records checksums and table summaries.

Cloud DDL, history, count/foreign-key checks and the version marker commit in a single server-side transaction. Schema/history assertions prevent stale concurrent runners; failures abort the batch. Promotion is a separate operation: compatible committed migrations remain if promotion fails, and retrying skips applied files. Inspect status after an uncertain network response. Never automatically restore an old snapshot over a live database. For recovery, preserve current data, verify the snapshot, import it into a new Singapore database, validate application behavior, then update the deployment target and environment. Snapshot restoration alone would omit writes made after the snapshot.
