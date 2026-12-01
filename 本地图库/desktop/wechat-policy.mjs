import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'

export const wechatHome = 'https://wx.qq.com/'
const loginHost = /^(?:wx\d*\.qq\.com|web\d*\.wechat\.com)$/
const resourceHost = /(?:^|\.)(?:qq\.com|wechat\.com|qpic\.cn|qlogo\.cn|gtimg\.com)$/
export function allowedWechatURL(input, resource = false) {
  try {
    const url = new URL(input)
    return !url.username && !url.password && !url.port && (resource ? ['https:', 'wss:'].includes(url.protocol) && resourceHost.test(url.hostname) : url.protocol === 'https:' && loginHost.test(url.hostname))
  } catch { return false }
}

export const accountLimit = 8
const validId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const validName = name => typeof name === 'string' && name.trim().length > 0 && name.length <= 24
export function accountStore(file) {
  function list() {
    let accounts
    try { accounts = JSON.parse(readFileSync(file, 'utf8')) } catch (err) {
      if (err.code === 'ENOENT') return []
      throw new Error('无法读取本机微信账号列表。')
    }
    if (!Array.isArray(accounts) || accounts.length > accountLimit || !accounts.every(item => item && validId.test(item.id) && validName(item.name)) || new Set(accounts.map(item => item.id)).size !== accounts.length) throw new Error('本机微信账号列表格式异常。')
    return accounts
  }
  function save(accounts) {
    try { writeFileSync(file + '.tmp', JSON.stringify(accounts), { mode: 0o600 }); renameSync(file + '.tmp', file) } catch { throw new Error('无法保存本机微信账号列表。') }
  }
  return { list, add(name) {
    if (!validName(name)) throw new Error('请填写 1 至 24 字的账号备注。')
    const accounts = list()
    if (accounts.length >= accountLimit) throw new Error(`最多可添加 ${accountLimit} 个账号。`)
    if (accounts.some(item => item.name === name.trim())) throw new Error('已有相同备注，请换一个便于区分的名称。')
    const account = { id: randomUUID(), name: name.trim() }; save([...accounts, account]); return account
  }, require(id) {
    if (!list().some(item => item.id === id)) throw new Error('未找到这个微信账号。')
  }, remove(id) { save(list().filter(item => item.id !== id)) } }
}
