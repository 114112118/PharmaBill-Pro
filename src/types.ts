/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface Medicine {
  id: string;
  name: string;
  unitPrice: number;
  boxPrice: number;
  costPrice: number;
  stockQuantity: number;
  expiryDate?: string;
  lastUpdated: number;
}

export interface BillItem {
  id: string;
  medicineId: string;
  name: string;
  priceType: 'unit' | 'box';
  price: number;
  quantity: number;
  total: number;
}

export interface Bill {
  id: string;
  items: BillItem[];
  discount: number;
  discountType: 'percentage' | 'flat';
  subtotal: number;
  totalAmount: number;
  customerName?: string;
  date: number;
}

export interface PharmacySettings {
  pharmacyName: string;
  address?: string;
  phone?: string;
  taxNumber?: string;
  lowStockThreshold?: number;
}

export interface StockAdjustment {
  id: string;
  medicineId: string;
  medicineName: string;
  oldQuantity: number;
  newQuantity: number;
  type: 'Restock' | 'Damage' | 'Correction' | 'Other';
  notes?: string;
  timestamp: number;
}

