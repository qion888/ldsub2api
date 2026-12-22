export const SUB2API_SECTIONS = Object.freeze([
  Object.freeze({value: 'cards', label: 'JSON 推送', shortLabel: 'json推送', description: '核验卡密、下载账号并完成 JSON 推送', icon: 'key'}),
  Object.freeze({value: 'automation', label: '定时自动化与一键复活', shortLabel: '定时自动化', description: '管理 401 检测与登录复活计划，原地更新已导入账号', icon: 'timer'}),
  Object.freeze({value: 'revive', label: '一键复活', shortLabel: '一键复活', description: '检测 401 / 掉授权账号，优先续期，失败则用本地登录原地复活', icon: 'key'}),
  Object.freeze({value: 'accounts', label: '账号列表', shortLabel: '账号列表', description: '按名称、状态或平台查询全部账号。类型、分组、用量和勾选只作用于本页。刷新只读取列表，不会测试账号。', icon: 'database'}),
  Object.freeze({value: 'config', label: 'Sub2API 设置', shortLabel: 'Sub2API 设置', description: '配置服务地址与管理员密钥', icon: 'settings'}),
  Object.freeze({value: 'login', label: '单账号登录', shortLabel: '单账号登录', description: '登录单个账号并回传导入 Sub2API', icon: 'login'}),
  Object.freeze({value: 'login-batch', label: '批量登录', shortLabel: '批量登录', description: '批量登录账号并回传导入 Sub2API', icon: 'users'}),
  Object.freeze({value: 'migration', label: '授权与转换工作台', shortLabel: '授权与转换', description: '导出授权、回传 Codex、验证与转换会话文件', icon: 'key', adminOnly: true}),
  Object.freeze({value: 'vault', label: '账号仓库', shortLabel: '账号仓库', description: '管理员可单个或批量登记邮箱。按邮箱或远端 ID 查找记录，查看密码与 2FA 的保存状态。勾选后可对比或到批量页核对，不会自动登录或导入。', icon: 'vault'}),
  Object.freeze({value: 'activity', label: '运行日志', shortLabel: '运行日志', description: '查看登录、导出等任务日志', icon: 'activity'}),
]);

export const DEFAULT_SUB2API_SECTION = 'cards';

export function normalizeSub2ApiSection(value) {
  return SUB2API_SECTIONS.some(section => section.value === value) ? value : DEFAULT_SUB2API_SECTION;
}
