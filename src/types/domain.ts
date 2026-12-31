/** 领域类型（与数据库解耦，金额单位一律为“分”） */

import type { CurrencyCode } from '@/domain/currency';
import type { WalletKind } from '@/domain/wallet';

export type LedgerType = 'personal' | 'family';
export type TxKind = 'expense' | 'income';
export type FamilyRole = 'owner' | 'member';

/**
 * 流水形态：normal=普通收支（计入收支统计/预算），
 * transfer=钱包间转账（不计收支，只转移余额），adjustment=钱包余额校准（不计收支，只拉平余额）。
 */
export type TransactionEntryType = 'normal' | 'transfer' | 'adjustment';

/** 个人钱包桶的期初配置（固定 5 桶；未配置行时默认期初余额 0） */
export interface UserWallet {
  kind: WalletKind;
  /** 期初余额（分），信用卡欠款以负数表示 */
  initialBalance: number;
  /** 期初时间点 ISO：只统计不早于该时间的本桶流水 */
  initialAt: string;
}

export const KIND_LABEL: Record<TxKind, string> = {
  expense: '支出',
  income: '收入',
};

export interface Profile {
  id: string;
  nickname: string;
  avatarUrl: string | null;
}

export interface Family {
  id: string;
  name: string;
  ownerId: string;
  inviteCode: string;
  createdAt: string;
}

export interface FamilyMember {
  familyId: string;
  userId: string;
  role: FamilyRole;
  nickname: string;
  avatarUrl: string | null;
  joinedAt: string;
}

export interface Ledger {
  id: string;
  name: string;
  type: LedgerType;
  ownerId: string;
  familyId: string | null;
  /** 月度预算（分），0 表示未设置 */
  monthlyBudget: number;
  createdAt: string;
}

export interface Category {
  id: string;
  ledgerId: string;
  name: string;
  icon: string;
  kind: TxKind;
  sortOrder: number;
}

/** 记账标签：属于账本的某个分类，可在同分类下反复选用 */
export interface Tag {
  id: string;
  ledgerId: string;
  /** 所属分类 ID（标签只在所属分类下展示与新增） */
  categoryId: string;
  name: string;
  createdAt: string;
}

/**
 * 记账类型扩展属性：数据库以 JSONB 保存，后续新增类型无需改表。
 * 当前仅支持 reimbursement（可报销）与 reimbursed（已报销），新增布尔类型时在此追加字段即可。
 */
export interface TransactionAttributes {
  /** 是否可报销（记账时标记；只有可报销的支出才能被右滑确认报销） */
  reimbursement: boolean;
  /**
   * 是否已报销。仅在账单页右滑确认时写入，取消报销时删除该字段（而非留 false）。
   * 已报销的支出不计入总消费金额。
   */
  reimbursed?: boolean;
  /** 预留扩展：后续记账类型均以布尔值追加 */
  [key: string]: boolean | undefined;
}

export interface Transaction {
  id: string;
  ledgerId: string;
  /** 普通收支必填；转账与余额校准为 null */
  categoryId: string | null;
  /** 流水形态；本地旧快照可能缺失该字段，读取方按 normal 兜底 */
  entryType: TransactionEntryType;
  /** 关联的个人钱包桶：普通收支/校准为变动桶，转账为转出桶；null 表示未关联钱包 */
  walletId: WalletKind | null;
  /** 转入钱包桶（仅转账非空） */
  toWalletId: WalletKind | null;
  kind: TxKind;
  /** 金额，单位：该币种的最小单位（人民币/美元为分） */
  amount: number;
  /** 币种，默认 CNY */
  currency: CurrencyCode;
  /** 标签名快照数组，空数组表示未打标签；标签库删除后不影响存量流水 */
  tagNames: string[];
  /** 本笔备注；与标签分开，仅属于本笔、不可复用 */
  note: string;
  /** 记账类型扩展属性（当前含是否报销） */
  attributes: TransactionAttributes;
  /** 本笔账单图片的公开访问 URL，最多 3 张 */
  images: string[];
  /** ISO 8601 */
  occurredAt: string;
  createdBy: string;
}

export interface CreateTransactionInput {
  ledgerId: string;
  categoryId: string | null;
  entryType?: TransactionEntryType;
  walletId?: WalletKind | null;
  toWalletId?: WalletKind | null;
  kind: TxKind;
  amount: number;
  currency: CurrencyCode;
  tagNames: string[];
  note: string;
  attributes: TransactionAttributes;
  images: string[];
  occurredAt: string;
}

export interface UpdateTransactionInput {
  categoryId?: string | null;
  entryType?: TransactionEntryType;
  walletId?: WalletKind | null;
  toWalletId?: WalletKind | null;
  kind?: TxKind;
  amount?: number;
  currency?: CurrencyCode;
  tagNames?: string[];
  note?: string;
  attributes?: TransactionAttributes;
  images?: string[];
  occurredAt?: string;
}

/** 定时记账频率：monthly=每月某天，weekly=每周某天 */
export type RecurringFrequency = 'monthly' | 'weekly';

/** 定时记账计划：每月几号或每周周几 */
export type RecurringSchedule =
  | { frequency: 'monthly'; monthlyDay: number }
  | { frequency: 'weekly'; weeklyDay: number };

/** 定时记账规则：到期后由 Supabase Cron 生成真实流水，本身不计入账本记录 */
export interface RecurringRule {
  id: string;
  ledgerId: string;
  categoryId: string;
  kind: TxKind;
  /** 金额，单位：该币种的最小单位（人民币/美元为分） */
  amount: number;
  currency: CurrencyCode;
  tagNames: string[];
  note: string;
  attributes: TransactionAttributes;
  images: string[];
  schedule: RecurringSchedule;
  /** IANA 时区名，例如 Asia/Shanghai */
  timeZone: string;
  /** 下一次生成日期，本地日期 yyyy-MM-dd */
  nextRunOn: string;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
}

export interface CreateRecurringRuleInput {
  ledgerId: string;
  categoryId: string;
  kind: TxKind;
  amount: number;
  currency: CurrencyCode;
  tagNames: string[];
  note: string;
  attributes: TransactionAttributes;
  images: string[];
  schedule: RecurringSchedule;
  timeZone: string;
  nextRunOn: string;
}

export interface UpdateRecurringRuleInput {
  categoryId?: string;
  kind?: TxKind;
  amount?: number;
  currency?: CurrencyCode;
  tagNames?: string[];
  note?: string;
  attributes?: TransactionAttributes;
  images?: string[];
  schedule?: RecurringSchedule;
  timeZone?: string;
  nextRunOn?: string;
  isActive?: boolean;
}

export interface TagInput {
  ledgerId: string;
  categoryId: string;
  name: string;
}

export interface CategoryInput {
  ledgerId: string;
  name: string;
  icon: string;
  kind: TxKind;
  sortOrder: number;
}

/** 应用更新：由 GitHub Release 映射而来（仅正式发布版本） */
export interface AppRelease {
  /** Release tag，如 `v0.1.7` */
  tagName: string;
  /** 归一化版本号，如 `0.1.7` */
  version: string;
  /** Release 标题 */
  title: string;
  /** Release 说明原文（可能含可选的 SHA256 / 镜像行） */
  notes: string;
  /** Release 页面地址（无可下载安装包时给用户兜底跳转） */
  pageUrl: string;
  /** 安装包下载地址 */
  apkUrl: string;
  /** 安装包字节数（GitHub 提供，用于下载前后校验） */
  apkSize: number | null;
  /** 安装包 SHA-256（来自 Release 说明，可能缺失） */
  sha256: string | null;
  /** 说明里声明的镜像地址（国内加速用） */
  mirrors: string[];
  /** 发布时间（ISO 字符串） */
  publishedAt: string | null;
}
