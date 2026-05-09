import type { FieldValue, Timestamp } from 'firebase/firestore';

export type UserRole = 'employee' | 'admin';

export interface User {
  uid: string;
  email: string;
  username: string;
  fullName: string;
  employeeId: string;
  role: UserRole;
}

export type ExpenseStatus = 'pending' | 'approved' | 'rejected';

export interface ExpenseRequest {
  id?: string;
  employeeName: string;
  ownerUid: string;
  ownerEmail: string;
  employeeFullName: string;
  employeeId: string;
  branch: string;
  date: string; // apply date
  paymentDate: string; // payment date
  amountCFA: number;
  amountUSD: number;
  amountRMB?: number;
  background: string;
  goal: string;
  purpose?: string;
  supplementary?: string;
  calculationBasis?: string;
  budgetSource?: string;
  costAttribution?: string;
  category: string;
  remarks?: string;
  status: ExpenseStatus;
  createdAt: Timestamp | FieldValue;
  reviewedBy?: string;
  reviewedByEmail?: string;
  reviewedByName?: string;
  reviewedAt?: Timestamp | FieldValue;
}

export type Language = 'fr' | 'zh';

export const TRANSLATIONS = {
  fr: {
    loginTitle: 'Connexion au système de frais',
    username: 'Nom d\'utilisateur',
    password: 'Mot de passe',
    login: 'Se connecter',
    submitRequest: 'Soumettre une demande',
    branch: 'Département / Succursale',
    employeeId: 'ID de l\'employé',
    date: 'Date de demande',
    fullName: 'Nom du demandeur',
    background: 'Contexte et motif',
    goal: 'Usage ou objectif',
    supplementary: 'Éléments supplémentaires',
    amountCFA: 'Montant (XOF)',
    amountUSD: 'Montant (USD)',
    amountRMB: 'Montant (RMB)',
    calculationBasis: 'Base de calcul des coûts',
    budgetSource: 'Source du budget',
    paymentDate: 'Date de paiement des frais',
    costAttribution: 'Attribution des coûts',
    remarks: 'Remarques / Commentaires',
    submit: 'Soumettre',
    pending: 'En attente',
    processed: 'Traité',
    noRequests: 'Aucune demande trouvée',
    approve: 'Approuver',
    reject: 'Rejeter',
    logout: 'Déconnexion',
    exportAudit: 'Exporter l\'audit',
    category: 'Catégorie',
    selectCategory: '== Veuillez choisir ==',
    categories: {
      distributorsCommission: 'Commissions distributeurs',
      agencyCommission: 'Commissions d\'agence',
      rentalFee: 'Location de biens et véhicules',
      trainingFee: 'Frais de formation',
      customsClearanceFee: 'Frais de dédouanement',
      publicRelationFee: 'Frais de relations publiques',
      staffPayrollBonus: 'Salaires et primes du personnel',
      otherDailyExpenses: 'Autres dépenses quotidiennes',
      normalTaxExpenses: 'Impôts et taxes normaux',
      abnormalTaxExpenses: 'Frais fiscaux anormaux (amendes)',
      advertisingCharity: 'Publicité et dons',
      businessEntertainment: 'Frais de réception'
    }
  },
  zh: {
    loginTitle: '费用报销系统登录',
    username: '用户名',
    password: '密码',
    login: '登录',
    submitRequest: '提交申请',
    branch: '部门/分公司',
    employeeId: '申请人工号',
    date: '申请日期',
    fullName: '申请人姓名',
    background: '事由及背景',
    goal: '用途或目的',
    supplementary: '补充事项',
    amountCFA: '费用金额 (XOF)',
    amountUSD: '费用金额 (美元)',
    amountRMB: '费用金额 (人民币)',
    calculationBasis: '费用测算依据',
    budgetSource: '预算来源',
    paymentDate: '费用支付日期',
    costAttribution: '费用归属',
    remarks: '备注',
    submit: '提交',
    pending: '待审核',
    processed: '已审核',
    noRequests: '未找到申请',
    approve: '同意',
    reject: '驳回',
    logout: '退出登录',
    exportAudit: '导出审核',
    category: '费用类别',
    selectCategory: '== 请选择 ==',
    categories: {
      distributorsCommission: '经销商工资',
      agencyCommission: '代办费',
      rentalFee: '房屋及车辆租赁费',
      trainingFee: '教育培训费',
      customsClearanceFee: '清关费',
      publicRelationFee: '公关费',
      staffPayrollBonus: '员工薪酬/奖金',
      otherDailyExpenses: '其他日常费用',
      normalTaxExpenses: '正常税费',
      abnormalTaxExpenses: '非正常税费（罚款、补缴）',
      advertisingCharity: '广告宣传&公益捐赠',
      businessEntertainment: '招待费'
    }
  }
};
