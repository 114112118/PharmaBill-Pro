/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Plus, 
  Search, 
  Trash2, 
  Printer, 
  Settings as SettingsIcon, 
  Package, 
  Receipt, 
  Upload, 
  Edit2, 
  X,
  ChevronDown,
  ChevronUp,
  Download,
  CheckCircle,
  AlertCircle,
  History,
  Eye,
  Calendar,
  Banknote,
  TrendingUp,
  Percent,
  ClipboardList,
  LogOut
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signOut, 
  onAuthStateChanged, 
  updateProfile,
  signInWithPopup,
  GoogleAuthProvider
} from 'firebase/auth';
import { 
  doc, 
  setDoc, 
  deleteDoc, 
  collection, 
  getDocs, 
  getDoc 
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { Medicine, BillItem, Bill, PharmacySettings, StockAdjustment } from './types';

// --- Utilities ---
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const STORAGE_KEYS = {
  INVENTORY: 'pharma_inventory',
  SETTINGS: 'pharma_settings',
  HISTORY: 'pharma_bill_history',
  ADJUSTMENTS: 'pharma_stock_adjustments'
};

// --- Cloud Save Utilities conforming to Firestore errors requirements ---
enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function cleanForFirestore<T>(data: T): any {
  if (data === null || data === undefined) {
    return null;
  }
  if (Array.isArray(data)) {
    return data
      .filter(item => item !== undefined)
      .map(item => cleanForFirestore(item));
  }
  if (typeof data === 'object') {
    const cleaned: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        cleaned[key] = (typeof value === 'object' && value !== null) ? cleanForFirestore(value) : value;
      }
    }
    return cleaned;
  }
  return data;
}

const saveMedicineToCloud = async (userId: string, med: Medicine) => {
  const path = `users/${userId}/inventory/${med.id}`;
  try {
    const payload = cleanForFirestore(med);
    await setDoc(doc(db, 'users', userId, 'inventory', med.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

const deleteMedicineFromCloud = async (userId: string, medId: string) => {
  const path = `users/${userId}/inventory/${medId}`;
  try {
    await deleteDoc(doc(db, 'users', userId, 'inventory', medId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
};

const saveBillToCloud = async (userId: string, bill: Bill) => {
  const path = `users/${userId}/bills/${bill.id}`;
  try {
    const payload = cleanForFirestore(bill);
    await setDoc(doc(db, 'users', userId, 'bills', bill.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

const saveAdjustmentToCloud = async (userId: string, adj: StockAdjustment) => {
  const path = `users/${userId}/adjustments/${adj.id}`;
  try {
    const payload = cleanForFirestore(adj);
    await setDoc(doc(db, 'users', userId, 'adjustments', adj.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

const saveSettingsToCloud = async (userId: string, sets: PharmacySettings) => {
  const path = `users/${userId}/settings/current`;
  try {
    const payload = cleanForFirestore(sets);
    await setDoc(doc(db, 'users', userId, 'settings', 'current'), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
};

const loadUserData = async (userId: string) => {
  const cloudInv: Medicine[] = [];
  const cloudBills: Bill[] = [];
  const cloudAdjs: StockAdjustment[] = [];
  let cloudSettings: PharmacySettings | null = null;

  // fetch inventory
  try {
    const invSnap = await getDocs(collection(db, 'users', userId, 'inventory'));
    invSnap.forEach(docSnap => {
      cloudInv.push(docSnap.data() as Medicine);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${userId}/inventory`);
  }

  // fetch bills
  try {
    const billsSnap = await getDocs(collection(db, 'users', userId, 'bills'));
    billsSnap.forEach(docSnap => {
      cloudBills.push(docSnap.data() as Bill);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${userId}/bills`);
  }

  // fetch adjustments
  try {
    const adjSnap = await getDocs(collection(db, 'users', userId, 'adjustments'));
    adjSnap.forEach(docSnap => {
      cloudAdjs.push(docSnap.data() as StockAdjustment);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${userId}/adjustments`);
  }

  // fetch settings
  try {
    const settingsDoc = await getDoc(doc(db, 'users', userId, 'settings', 'current'));
    if (settingsDoc.exists()) {
      cloudSettings = settingsDoc.data() as PharmacySettings;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${userId}/settings/current`);
  }

  return { cloudInv, cloudBills, cloudAdjs, cloudSettings };
};

// --- Main App Component ---
export default function App() {
  // Auth State
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState<'signin' | 'register'>('signin');
  const [userIdInput, setUserIdInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [authError, setAuthError] = useState('');
  const [authProcessing, setAuthProcessing] = useState(false);

  // App State
  const [activeTab, setActiveTab ] = useState<'billing' | 'history' | 'inventory' | 'settings'>('billing');
  const [inventory, setInventory] = useState<Medicine[]>([]);
  const [history, setHistory] = useState<Bill[]>([]);
  const [adjustments, setAdjustments] = useState<StockAdjustment[]>([]);
  const [settings, setSettings] = useState<PharmacySettings>({
    pharmacyName: 'My Pharmacy',
    address: '123 Health Street',
    phone: '+1 234 567 890',
    lowStockThreshold: 10,
  });
  
  // Billing State
  const [currentBillItems, setCurrentBillItems] = useState<BillItem[]>([]);
  const [discount, setDiscount] = useState<number>(0);
  const [discountType, setDiscountType] = useState<'percentage' | 'flat'>('percentage');
  const [customerName, setCustomerName] = useState('');
  
  // Active Bill for printing/reprinting
  const [activeBillToPrint, setActiveBillToPrint] = useState<Bill | null>(null);
  
  // History Tab UI State
  const [selectedHistoryBill, setSelectedHistoryBill] = useState<Bill | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [historyDateFilter, setHistoryDateFilter] = useState<'all' | 'today' | 'week'>('all');
  const [isViewingMonthlySummary, setIsViewingMonthlySummary] = useState(false);
  
  // Inventory UI State
  const [isAddingMedicine, setIsAddingMedicine] = useState(false);
  const [editingMedicine, setEditingMedicine] = useState<Medicine | null>(null);
  const [adjustingMedicine, setAdjustingMedicine] = useState<Medicine | null>(null); // For manual stock adjustments
  const [isViewingAdjustments, setIsViewingAdjustments] = useState(false); // To view stock adjustment list/history
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventoryFilter, setInventoryFilter] = useState<'all' | 'low_stock'>('all');


  // Auth listener and cloud synchronizer
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        setCurrentUser(firebaseUser);
        setAuthLoading(true);
        setAuthError('');
        try {
          const { cloudInv, cloudBills, cloudAdjs, cloudSettings } = await loadUserData(firebaseUser.uid);
          
          if (cloudInv.length === 0 && cloudBills.length === 0 && cloudAdjs.length === 0 && !cloudSettings) {
            // New user, let's check local storage to migrate existing offline data
            const savedInventory = localStorage.getItem(STORAGE_KEYS.INVENTORY);
            const savedSettings = localStorage.getItem(STORAGE_KEYS.SETTINGS);
            const savedHistory = localStorage.getItem(STORAGE_KEYS.HISTORY);
            const savedAdjustments = localStorage.getItem(STORAGE_KEYS.ADJUSTMENTS);

            let localInv: Medicine[] = [];
            let localBills: Bill[] = [];
            let localAdjs: StockAdjustment[] = [];
            let localSets: PharmacySettings = settings;

            if (savedInventory) {
              try {
                localInv = JSON.parse(savedInventory);
              } catch (e) {}
            }
            if (savedSettings) {
              try {
                localSets = JSON.parse(savedSettings);
              } catch (e) {}
            }
            if (savedHistory) {
              try {
                localBills = JSON.parse(savedHistory);
              } catch (e) {}
            }
            if (savedAdjustments) {
              try {
                localAdjs = JSON.parse(savedAdjustments);
              } catch (e) {}
            }

            // Sync what we can to cloud!
            if (localInv.length > 0) {
              for (const med of localInv) {
                try {
                  await saveMedicineToCloud(firebaseUser.uid, med);
                } catch (saveErr) {
                  console.error("Migration error saving item to cloud:", med.id, saveErr);
                }
              }
              setInventory(localInv);
            } else {
              setInventory([]);
            }

            if (localBills.length > 0) {
              for (const bill of localBills) {
                try {
                  await saveBillToCloud(firebaseUser.uid, bill);
                } catch (saveErr) {
                  console.error("Migration error saving bill to cloud:", bill.id, saveErr);
                }
              }
              setHistory(localBills);
            } else {
              setHistory([]);
            }

            if (localAdjs.length > 0) {
              for (const adj of localAdjs) {
                try {
                  await saveAdjustmentToCloud(firebaseUser.uid, adj);
                } catch (saveErr) {
                  console.error("Migration error saving adjustment to cloud:", adj.id, saveErr);
                }
              }
              setAdjustments(localAdjs);
            } else {
              setAdjustments([]);
            }

            if (localSets) {
              if (firebaseUser.displayName && (!localSets.pharmacyName || localSets.pharmacyName === 'My Pharmacy')) {
                localSets.pharmacyName = firebaseUser.displayName;
              }
              await saveSettingsToCloud(firebaseUser.uid, localSets);
              setSettings(localSets);
            }
          } else {
            // Load cloud data directly
            setInventory(cloudInv);
            setHistory(cloudBills);
            setAdjustments(cloudAdjs);
            if (cloudSettings) {
              setSettings(cloudSettings);
            }
          }
        } catch (err: any) {
          console.error("Error loading user data from Firestore", err);
          setAuthError("Failed to load cloud pharmacy data. Please check connection.");
        } finally {
          setAuthLoading(false);
        }
      } else {
        // Logged out
        setCurrentUser(null);
        setInventory([]);
        setHistory([]);
        setAdjustments([]);
        setSettings({
          pharmacyName: 'My Pharmacy',
          address: '123 Health Street',
          phone: '+1 234 567 890',
          lowStockThreshold: 10,
        });
        setAuthLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  // Save Inventory Backups
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.INVENTORY, JSON.stringify(inventory));
  }, [inventory]);

  // Save Settings Local + Cloud
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
    if (currentUser) {
      saveSettingsToCloud(currentUser.uid, settings).catch(err => {
        console.error("Error auto-saving settings to cloud", err);
      });
    }
  }, [settings, currentUser]);

  // Save Billing History Backups
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(history));
  }, [history]);

  // Save Stock Adjustments Backups
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.ADJUSTMENTS, JSON.stringify(adjustments));
  }, [adjustments]);

  // Derived Billing Data
  const subtotal = currentBillItems.reduce((acc, item) => acc + item.total, 0);
  
  const lowStockItemsCount = useMemo(() => {
    const threshold = settings.lowStockThreshold ?? 10;
    return inventory.filter(m => (m.stockQuantity ?? 0) < threshold).length;
  }, [inventory, settings.lowStockThreshold]);
  const discountAmount = discountType === 'percentage' 
    ? (subtotal * discount) / 100 
    : discount;
  const totalAmount = Math.max(0, subtotal - discountAmount);

  // Derived Billing History Data
  const historyMetrics = useMemo(() => {
    const totalEarnings = history.reduce((acc, b) => acc + b.totalAmount, 0);
    const totalTransactions = history.length;
    const averageValue = totalTransactions ? (totalEarnings / totalTransactions) : 0;
    return { totalEarnings, totalTransactions, averageValue };
  }, [history]);

  const monthlyMetrics = useMemo(() => {
    const groups: { [key: string]: { monthLabel: string; year: number; monthNum: number; earnings: number; count: number } } = {};
    
    history.forEach(bill => {
      const date = new Date(bill.date);
      const year = date.getFullYear();
      const monthNum = date.getMonth(); // 0-11
      const monthLabel = date.toLocaleString('default', { month: 'long', year: 'numeric' });
      const key = `${year}-${String(monthNum + 1).padStart(2, '0')}`;
      
      if (!groups[key]) {
        groups[key] = {
          monthLabel,
          year,
          monthNum,
          earnings: 0,
          count: 0
        };
      }
      groups[key].earnings += bill.totalAmount;
      groups[key].count += 1;
    });
    
    return Object.entries(groups).map(([key, value]) => ({
      key,
      ...value,
      average: value.count > 0 ? value.earnings / value.count : 0
    })).sort((a, b) => b.key.localeCompare(a.key));
  }, [history]);

  // Derived Inventory and Profit Metrics
  const inventoryStats = useMemo(() => {
    let totalCost = 0;
    let totalValue = 0;
    let totalUnits = 0;
    
    inventory.forEach(item => {
      const qty = item.stockQuantity ?? 0;
      const costSec = item.costPrice ?? 0;
      const priceSec = item.unitPrice ?? 0;
      
      totalCost += qty * costSec;
      totalValue += qty * priceSec;
      totalUnits += qty;
    });
    
    const potentialProfit = totalValue - totalCost;
    const avgMargin = totalValue > 0 ? (potentialProfit / totalValue) * 100 : 0;
    
    return {
      totalCost,
      totalValue,
      totalUnits,
      potentialProfit,
      avgMargin
    };
  }, [inventory]);

  const filteredHistory = useMemo(() => {
    return history.filter(b => {
      const dbDate = new Date(b.date);
      const today = new Date();
      
      let dateMatch = true;
      if (historyDateFilter === 'today') {
        dateMatch = dbDate.toDateString() === today.toDateString();
      } else if (historyDateFilter === 'week') {
        const oneWeekAgo = new Date();
        oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
        dateMatch = dbDate >= oneWeekAgo;
      }
      
      const searchMatch = !historySearch || 
        b.customerName?.toLowerCase().includes(historySearch.toLowerCase()) ||
        b.items.some(item => item.name.toLowerCase().includes(historySearch.toLowerCase()));
        
      return dateMatch && searchMatch;
    });
  }, [history, historySearch, historyDateFilter]);

  // --- Handlers ---
  const handleAddMedicine = async (medicine: Omit<Medicine, 'id' | 'lastUpdated'>) => {
    const newMedicine: Medicine = {
      ...medicine,
      id: crypto.randomUUID(),
      lastUpdated: Date.now()
    };
    setInventory(prev => [newMedicine, ...prev]);
    setIsAddingMedicine(false);
    if (currentUser) {
      await saveMedicineToCloud(currentUser.uid, newMedicine).catch(err => console.error(err));
    }
  };

  const handleUpdateMedicine = async (id: string, updates: Partial<Medicine>) => {
    setInventory(prev => {
      const updatedList = prev.map(m => {
        if (m.id === id) {
          const updated: Medicine = { ...m, ...updates, lastUpdated: Date.now() };
          if (!updates.expiryDate) {
            delete updated.expiryDate;
          }
          return updated;
        }
        return m;
      });
      if (currentUser) {
        const target = updatedList.find(m => m.id === id);
        if (target) {
          saveMedicineToCloud(currentUser.uid, target).catch(err => console.error(err));
        }
      }
      return updatedList;
    });
    setEditingMedicine(null);
  };

  const handleDeleteMedicine = async (id: string) => {
    if (confirm('Are you sure you want to delete this medicine?')) {
      setInventory(prev => prev.filter(m => m.id !== id));
      if (currentUser) {
        await deleteMedicineFromCloud(currentUser.uid, id).catch(err => console.error(err));
      }
    }
  };

  const handleAddItemToBill = (item: BillItem) => {
    setCurrentBillItems(prev => [...prev, item]);
  };

  const handleRemoveBillItem = (id: string) => {
    setCurrentBillItems(prev => prev.filter(item => item.id !== id));
  };

  const handleResetApp = () => {
    if (confirm('THIS WILL ERASE ALL DATA. Are you sure?')) {
      localStorage.clear();
      window.location.reload();
    }
  };

  const handlePrint = (bill?: Bill | any) => {
    if (bill && typeof bill === 'object' && 'id' in bill && typeof bill.id === 'string' && bill.id !== 'draft') {
      // Print past bill from history
      setActiveBillToPrint(bill);
      setTimeout(() => {
        window.focus();
        window.print();
      }, 50);
    } else {
      // Print current draft
      if (currentBillItems.length === 0) return;
      const newBill: Bill = {
        id: crypto.randomUUID(),
        customerName: customerName || 'Cash Customer',
        date: Date.now(),
        items: [...currentBillItems],
        subtotal,
        discount,
        discountType,
        totalAmount
      };

      // Deduct stock levels for items in the invoice
      setInventory(prevInventory => {
        const updatedInventory = prevInventory.map(med => {
          const billedItem = currentBillItems.find(item => item.medicineId === med.id);
          if (billedItem) {
            const currentStock = med.stockQuantity ?? 0;
            const newStock = Math.max(0, currentStock - billedItem.quantity);
            return {
              ...med,
              stockQuantity: newStock,
              lastUpdated: Date.now()
            };
          }
          return med;
        });

        // Cloud sync each changed medicine
        if (currentUser) {
          updatedInventory.forEach(async (med) => {
            const billedItem = currentBillItems.find(item => item.medicineId === med.id);
            if (billedItem) {
              await saveMedicineToCloud(currentUser.uid, med).catch(err => console.error(err));
            }
          });
        }

        return updatedInventory;
      });

      setHistory(prev => {
        if (currentUser) {
          saveBillToCloud(currentUser.uid, newBill).catch(err => console.error(err));
        }
        return [newBill, ...prev];
      });

      setActiveBillToPrint(newBill);
      setTimeout(() => {
        window.focus();
        window.print();
      }, 50);
    }
  };

  const handleDownloadPDF = (bill: Bill) => {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4'
    });

    // Color definitions
    const primaryColor = [16, 185, 129]; // Emerald 600
    const darkGray = [30, 41, 59]; // Slate 800
    const lightGray = [100, 116, 139]; // Slate 500
    const bgGray = [248, 250, 252]; // Slate 50
    const borderGray = [226, 232, 240]; // Slate 200

    // Set page margin
    const margin = 15;
    let y = 20;

    // Headings / Fonts styling
    // Title / Header
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.text(settings.pharmacyName, margin, y);
    
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(lightGray[0], lightGray[1], lightGray[2]);
    y += 6;
    if (settings.address) {
      doc.text(settings.address, margin, y);
      y += 5;
    }
    if (settings.phone) {
      doc.text(`Phone: ${settings.phone}`, margin, y);
      y += 5;
    }

    // Invoice Meta (on the right)
    y = 20;
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(darkGray[0], darkGray[1], darkGray[2]);
    doc.text('INVOICE', 210 - margin, y, { align: 'right' });

    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(lightGray[0], lightGray[1], lightGray[2]);
    y += 6;
    doc.text(`Invoice #: ${bill.id.slice(0, 8).toUpperCase()}`, 210 - margin, y, { align: 'right' });
    y += 5;
    doc.text(`Date: ${new Date(bill.date).toLocaleString()}`, 210 - margin, y, { align: 'right' });

    // Divider line
    y = Math.max(y + 10, 42);
    doc.setDrawColor(borderGray[0], borderGray[1], borderGray[2]);
    doc.setLineWidth(0.5);
    doc.line(margin, y, 210 - margin, y);

    // Bill To section
    y += 8;
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(lightGray[0], lightGray[1], lightGray[2]);
    doc.text('BILLED TO:', margin, y);
    
    if (settings.taxNumber) {
      doc.text('TAX ID / LICENSE:', 210 - margin - 40, y);
    }

    y += 5;
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(darkGray[0], darkGray[1], darkGray[2]);
    doc.text(bill.customerName || 'Cash Customer', margin, y);

    if (settings.taxNumber) {
      doc.setFont('Helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(darkGray[0], darkGray[1], darkGray[2]);
      doc.text(settings.taxNumber, 210 - margin - 40, y);
    }

    // Divider
    y += 10;
    doc.line(margin, y, 210 - margin, y);

    // Table Header
    y += 8;
    doc.setFillColor(bgGray[0], bgGray[1], bgGray[2]);
    doc.rect(margin, y, 210 - (margin * 2), 8, 'F');
    
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(darkGray[0], darkGray[1], darkGray[2]);
    doc.text('Medicine / Item', margin + 3, y + 5.5);
    doc.text('Price Basis', margin + 70, y + 5.5);
    doc.text('Qty', margin + 110, y + 5.5, { align: 'center' });
    doc.text('Price', margin + 140, y + 5.5, { align: 'right' });
    doc.text('Total', 210 - margin - 3, y + 5.5, { align: 'right' });

    // Table Rows
    y += 8;
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(darkGray[0], darkGray[1], darkGray[2]);
    
    bill.items.forEach((item, index) => {
      // Background shading for alternate rows
      if (index % 2 === 1) {
        doc.setFillColor(252, 252, 252);
        doc.rect(margin, y, 210 - (margin * 2), 8, 'F');
      }
      
      doc.text(item.name, margin + 3, y + 5.5);
      doc.text(item.priceType.charAt(0).toUpperCase() + item.priceType.slice(1), margin + 70, y + 5.5);
      doc.text(item.quantity.toString(), margin + 110, y + 5.5, { align: 'center' });
      doc.text(`Tk ${item.price.toFixed(2)}`, margin + 140, y + 5.5, { align: 'right' });
      doc.text(`Tk ${item.total.toFixed(2)}`, 210 - margin - 3, y + 5.5, { align: 'right' });
      
      // Bottom border for each row
      doc.setDrawColor(241, 245, 249);
      doc.line(margin, y + 8, 210 - margin, y + 8);
      
      y += 8;
    });

    // Summary calculations block
    y += 10;
    const summaryX = 130;
    doc.setDrawColor(borderGray[0], borderGray[1], borderGray[2]);
    doc.line(summaryX, y, 210 - margin, y);

    y += 6;
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(lightGray[0], lightGray[1], lightGray[2]);
    doc.text('Subtotal:', summaryX, y);
    doc.setFont('Helvetica', 'bold');
    doc.setTextColor(darkGray[0], darkGray[1], darkGray[2]);
    doc.text(`Tk ${bill.subtotal.toFixed(2)}`, 210 - margin - 3, y, { align: 'right' });

    const billDiscountAmount = bill.discountType === 'percentage'
      ? (bill.subtotal * bill.discount) / 100
      : bill.discount;

    if (bill.discount > 0) {
      y += 6;
      doc.setFont('Helvetica', 'normal');
      doc.setTextColor(lightGray[0], lightGray[1], lightGray[2]);
      doc.text(`Discount (${bill.discountType === 'percentage' ? `${bill.discount}%` : 'flat'}):`, summaryX, y);
      doc.setFont('Helvetica', 'bold');
      doc.setTextColor(225, 29, 72); // rose 600 color for discount
      doc.text(`-Tk ${billDiscountAmount.toFixed(2)}`, 210 - margin - 3, y, { align: 'right' });
    }

    y += 8;
    doc.setDrawColor(primaryColor[0], primaryColor[1], primaryColor[2]);
    doc.setLineWidth(1);
    doc.line(summaryX, y, 210 - margin, y);

    y += 8;
    doc.setFont('Helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(darkGray[0], darkGray[1], darkGray[2]);
    doc.text('Total Amount:', summaryX, y);
    doc.setFont('Helvetica', 'bold');
    doc.text(`Tk ${bill.totalAmount.toFixed(2)}`, 210 - margin - 3, y, { align: 'right' });

    // Footer
    y = Math.max(y + 25, 260); // Ensure footer is at bottom
    doc.setDrawColor(borderGray[0], borderGray[1], borderGray[2]);
    doc.setLineWidth(0.5);
    doc.line(margin, y, 210 - margin, y);

    y += 6;
    doc.setFont('Helvetica', 'oblique');
    doc.setFontSize(9);
    doc.setTextColor(lightGray[0], lightGray[1], lightGray[2]);
    doc.text(`Thank you for choosing ${settings.pharmacyName}!`, 105, y, { align: 'center' });
    
    y += 4;
    doc.setFont('Helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('This is a system generated secure digital bill invoice.', 105, y, { align: 'center' });

    doc.save(`invoice_${bill.id.slice(0, 8).toUpperCase()}.pdf`);
  };

  // --- Render Helpers ---
  const filteredInventory = useMemo(() => {
    return inventory.filter(m => {
      const searchMatch = m.name.toLowerCase().includes(inventorySearch.toLowerCase());
      
      if (inventoryFilter === 'low_stock') {
        const threshold = settings.lowStockThreshold ?? 10;
        return searchMatch && (m.stockQuantity ?? 0) < threshold;
      }
      return searchMatch;
    });
  }, [inventory, inventorySearch, inventoryFilter, settings.lowStockThreshold]);

  // Adjustments states and useMemo
  const [adjustmentSearch, setAdjustmentSearch] = useState('');
  const [adjustmentReasonFilter, setAdjustmentReasonFilter] = useState<'all' | 'Restock' | 'Damage' | 'Correction' | 'Other'>('all');

  const filteredAdjustments = useMemo(() => {
    return adjustments.filter(adj => {
      const nameMatch = !adjustmentSearch || adj.medicineName.toLowerCase().includes(adjustmentSearch.toLowerCase());
      const reasonMatch = adjustmentReasonFilter === 'all' || adj.type === adjustmentReasonFilter;
      return nameMatch && reasonMatch;
    });
  }, [adjustments, adjustmentSearch, adjustmentReasonFilter]);

  const normalizeUserIdToEmail = (userId: string): string => {
    const trimmed = userId.trim().toLowerCase();
    if (trimmed.includes('@')) {
      return trimmed;
    }
    return `${trimmed}@pharma.app`;
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userIdInput.trim() || !passwordInput) {
      setAuthError('Please fill in all fields.');
      return;
    }
    setAuthProcessing(true);
    setAuthError('');
    try {
      const email = normalizeUserIdToEmail(userIdInput);
      await signInWithEmailAndPassword(auth, email, passwordInput);
      // Clean inputs
      setPasswordInput('');
    } catch (err: any) {
      console.error(err);
      let errMsg = 'Invalid user ID or password. Please try again.';
      if (err.code === 'auth/operation-not-allowed') {
        errMsg = 'Email/Password sign-in is not enabled in Firebase. Please enable Email/Password provider in your Firebase Console (Authentication > Sign-in method).';
      } else if (err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password' || err.code === 'auth/user-not-found' || err.code === 'auth/invalid-email') {
        errMsg = 'Invalid user ID or password. Please try again.';
      } else if (err.code === 'auth/network-request-failed') {
        errMsg = 'Network error. Please check your internet connection.';
      } else if (err?.message) {
        errMsg = err.message;
      }
      setAuthError(errMsg);
    } finally {
      setAuthProcessing(false);
    }
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userIdInput.trim() || !passwordInput || !displayNameInput.trim()) {
      setAuthError('Please fill in all fields.');
      return;
    }
    if (passwordInput.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }
    setAuthProcessing(true);
    setAuthError('');
    try {
      const email = normalizeUserIdToEmail(userIdInput);
      const userCredential = await createUserWithEmailAndPassword(auth, email, passwordInput);
      
      // Update Display Name
      await updateProfile(userCredential.user, {
        displayName: displayNameInput.trim()
      });

      // Force state update
      setCurrentUser({
        ...userCredential.user,
        displayName: displayNameInput.trim()
      });

      const customSettings = {
        ...settings,
        pharmacyName: displayNameInput.trim()
      };
      await saveSettingsToCloud(userCredential.user.uid, customSettings);
      setSettings(customSettings);

      // Clean inputs
      setPasswordInput('');
    } catch (err: any) {
      console.error(err);
      let errMsg = 'Failed to create account. Please try again.';
      if (err.code === 'auth/operation-not-allowed') {
        errMsg = 'Email/Password authentication is disabled. Please enable "Email/Password" in your Firebase Consol (Authentication > Sign-in method).';
      } else if (err.code === 'auth/email-already-in-use') {
        errMsg = 'This User ID is already taken. Please choose another one.';
      } else if (err.code === 'auth/invalid-email') {
        errMsg = 'Invalid character in User ID.';
      } else if (err.code === 'auth/network-request-failed') {
        errMsg = 'Network connection failed.';
      } else if (err?.message) {
        errMsg = err.message;
      }
      setAuthError(errMsg);
    } finally {
      setAuthProcessing(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthProcessing(true);
    setAuthError('');
    try {
      const provider = new GoogleAuthProvider();
      const userCredential = await signInWithPopup(auth, provider);
      
      if (userCredential.user) {
        const uid = userCredential.user.uid;
        const settingsDoc = await getDoc(doc(db, 'users', uid, 'settings', 'current'));
        if (!settingsDoc.exists()) {
          const customSettings = {
            ...settings,
            pharmacyName: userCredential.user.displayName || 'My Pharmacy'
          };
          await saveSettingsToCloud(uid, customSettings);
          setSettings(customSettings);
        }
      }
    } catch (err: any) {
      console.error(err);
      let errMsg = 'Failed to sign in with Google. Please try again.';
      if (err.code === 'auth/popup-blocked') {
        errMsg = 'The sign-in popup was blocked by your browser. Please enable popups or try again.';
      } else if (err.code === 'auth/network-request-failed') {
        errMsg = 'Network connection failed.';
      } else if (err?.message) {
        errMsg = err.message;
      }
      setAuthError(errMsg);
    } finally {
      setAuthProcessing(false);
    }
  };

  const handleSignOut = async () => {
    if (confirm('Are you sure you want to sign out?')) {
      await signOut(auth);
    }
  };

  const billToDisplay: Bill = activeBillToPrint || {
    id: 'draft',
    customerName: customerName || 'Cash Customer',
    date: Date.now(),
    items: currentBillItems,
    subtotal,
    discount,
    discountType,
    totalAmount
  };

  const displayDiscountAmount = billToDisplay.discountType === 'percentage'
    ? (billToDisplay.subtotal * billToDisplay.discount) / 100
    : billToDisplay.discount;

  // Loading state overlay
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center space-y-4">
          <div className="w-12 h-12 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="text-slate-500 font-medium font-sans">Connecting to Pharmacy Cloud...</p>
        </div>
      </div>
    );
  }

  // Login page overlay if not logged in
  if (!currentUser) {
    return (
      <div className="min-h-screen bg-slate-50/50 flex flex-col justify-center py-12 sm:px-6 lg:px-8 font-sans">
        <div className="sm:mx-auto sm:w-full sm:max-w-md">
          <div className="flex justify-center">
            <div className="bg-emerald-600 p-3.5 rounded-2xl text-white shadow-xl shadow-emerald-600/20">
              <Package size={32} />
            </div>
          </div>
          <h2 className="mt-6 text-center text-3xl font-extrabold text-slate-800 tracking-tight">
            Pharmabill Cloud
          </h2>
          <p className="mt-2 text-center text-sm text-slate-500 max-w">
            Manage your pharmacy inventory & billing across devices securely.
          </p>
        </div>

        <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md px-4">
          <div className="bg-white py-8 px-6 sm:px-10 rounded-3xl border border-slate-200/60 shadow-xl shadow-slate-100 space-y-6">
            
            {/* Tab selector */}
            <div className="flex bg-slate-100 p-1 rounded-xl">
              <button 
                type="button"
                onClick={() => {
                  setAuthMode('signin');
                  setAuthError('');
                }}
                className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all cursor-pointer ${
                  authMode === 'signin' 
                    ? 'bg-white text-emerald-600 shadow-sm' 
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Sign In
              </button>
              <button 
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setAuthError('');
                }}
                className={`flex-1 py-2 text-sm font-bold rounded-lg transition-all cursor-pointer ${
                  authMode === 'register' 
                    ? 'bg-white text-emerald-600 shadow-sm' 
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Create Account
              </button>
            </div>

            {authError && (
              <motion.div 
                initial={{ opacity: 0, y: -5 }}
                animate={{ opacity: 1, y: 0 }}
                className="p-3 bg-red-50 border border-red-100 text-red-600 rounded-xl text-xs font-semibold flex items-center gap-2"
              >
                <AlertCircle size={14} className="flex-none" />
                <span>{authError}</span>
              </motion.div>
            )}

            <form onSubmit={authMode === 'signin' ? handleSignIn : handleSignUp} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5 font-sans">
                  User ID / Username
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. ankurghosh or local email"
                  value={userIdInput}
                  onChange={(e) => setUserIdInput(e.target.value)}
                  disabled={authProcessing}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all font-medium text-sm"
                />
              </div>

              {authMode === 'register' && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  className="space-y-4 overflow-hidden"
                >
                  <div>
                    <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5 font-sans">
                      Pharmacy Name
                    </label>
                    <input
                      type="text"
                      required={authMode === 'register'}
                      placeholder="e.g. Ankur Pharmacy"
                      value={displayNameInput}
                      onChange={(e) => setDisplayNameInput(e.target.value)}
                      disabled={authProcessing}
                      className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all font-medium text-sm"
                    />
                  </div>
                </motion.div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5 font-sans">
                  Password
                </label>
                <input
                  type="password"
                  required
                  placeholder="••••••••"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  disabled={authProcessing}
                  className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all font-medium text-sm"
                />
              </div>

              <button
                type="submit"
                disabled={authProcessing}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:bg-emerald-400 text-white rounded-xl font-bold flex items-center justify-center gap-2 transition-all shadow-lg shadow-emerald-600/10 text-sm cursor-pointer"
              >
                {authProcessing ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                ) : authMode === 'signin' ? (
                  'Sign In to Dashboard'
                ) : (
                  'Register & Setup'
                )}
              </button>
            </form>

            <div className="relative flex py-1 items-center">
              <div className="flex-grow border-t border-slate-200"></div>
              <span className="flex-none mx-4 text-xs font-bold text-slate-400 uppercase tracking-widest font-sans">or</span>
              <div className="flex-grow border-t border-slate-200"></div>
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={authProcessing}
              id="google-signin-btn"
              className="w-full py-3 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 rounded-xl font-extrabold flex items-center justify-center gap-2.5 transition-all shadow-sm text-sm cursor-pointer font-sans"
            >
              <svg className="w-5 h-5 flex-none" viewBox="0 0 24 24" width="24" height="24" xmlns="http://www.w3.org/2000/svg">
                <g transform="matrix(1, 0, 0, 1, 0, 0)">
                  <path d="M21.35,11.1H12v2.7h5.38c-0.24,1.28 -0.96,2.37 -2.05,3.1l3.2,2.48c1.87,-1.72 2.95,-4.25 2.95,-7.28C21.48,11.75 21.43,11.4 21.35,11.1z" fill="#4285F4" />
                  <path d="M12,20.6c2.4,0 4.41,-0.79 5.88,-2.16l-3.2,-2.48c-0.89,0.59 -2.03,0.95 -3.42,0.95 -2.63,0 -4.86,-1.74 -5.65,-4.07H2.27v2.55C3.74,17.8 7.6,20.6 12,20.6z" fill="#34A853" />
                  <path d="M6.35,12.83c-0.2,-0.59 -0.31,-1.22 -0.31,-1.87s0.11,-1.28 0.31,-1.87V6.54H2.27c-0.67,1.34 -1.05,2.83 -1.05,4.42s0.38,3.08 1.05,4.42L6.35,12.83z" fill="#FBBC05" />
                  <path d="M12,5.7c1.3,0 2.47,0.45 3.39,1.32l2.53,-2.53C16.4,3.15 14.39,2.3 12,2.3 7.6,2.3 3.74,5.1 2.27,7.65l3.2,2.55C6.26,7.87 8.5,5.7 12,5.7z" fill="#EA4335" />
                </g>
              </svg>
              <span>Continue with Google</span>
            </button>

            <div className="text-center pt-2 border-t border-slate-100">
              <span className="text-xs text-slate-400">
                Data is saved persistently in the cloud. Access your stock of medicines from any device anytime!
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      {/* Sidebar - Navigation */}
      <nav className="no-print w-full md:w-64 bg-white border-b md:border-b-0 md:border-r border-slate-200 flex flex-col">
        <div className="p-6">
          <div className="flex items-center gap-3">
            <div className="bg-emerald-600 p-2 rounded-xl text-white">
              <Package size={24} />
            </div>
            <h1 className="font-bold text-xl tracking-tight text-slate-800 truncate">
              {settings.pharmacyName}
            </h1>
          </div>
        </div>

        <div className="flex-1 px-4 space-y-1">
          <NavButton 
            active={activeTab === 'billing'} 
            onClick={() => setActiveTab('billing')}
            icon={<Receipt size={20} />}
            label="Billing"
          />
          <NavButton 
            active={activeTab === 'history'} 
            onClick={() => setActiveTab('history')}
            icon={<History size={20} />}
            label="Billing History"
          />
          <NavButton 
            active={activeTab === 'inventory'} 
            onClick={() => setActiveTab('inventory')}
            icon={<Package size={20} />}
            label="Inventory"
          />
          <NavButton 
            active={activeTab === 'settings'} 
            onClick={() => setActiveTab('settings')}
            icon={<SettingsIcon size={20} />}
            label="Settings"
          />
        </div>

        <div className="p-4 border-t border-slate-100 space-y-3">
          {currentUser && (
            <div className="flex items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200/50">
              <div className="min-w-0 flex-1">
                <p className="text-[10px] uppercase font-bold tracking-wider text-slate-400 font-sans">User Session</p>
                <p className="text-xs font-black text-slate-700 truncate font-sans" title={currentUser.email}>
                  {currentUser.email?.split('@')[0]}
                </p>
              </div>
              <button 
                onClick={handleSignOut}
                className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors cursor-pointer flex-none"
                title="Sign Out"
                id="btn-sidebar-signout"
              >
                <LogOut size={16} />
              </button>
            </div>
          )}
          <p className="text-[10px] text-slate-400 font-extrabold tracking-wider font-mono uppercase">PHARMABILL v1.0.0</p>
        </div>
      </nav>

      {/* Main Content Area */}
      <main className="flex-1 p-4 md:p-8 no-print overflow-auto">
        {lowStockItemsCount > 0 && (
          <motion.div 
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-6 max-w-6xl mx-auto bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm"
          >
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-amber-100 text-amber-700 rounded-xl relative">
                <AlertCircle size={20} className="animate-bounce" />
                <span className="absolute -top-1 -right-1 flex h-3.5 w-3.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-rose-500"></span>
                </span>
              </div>
              <div>
                <h4 className="font-bold text-amber-900 text-sm">Low Stock Alert</h4>
                <p className="text-amber-700 text-xs mt-0.5">
                  There {lowStockItemsCount === 1 ? 'is' : 'are'} <strong className="font-bold">{lowStockItemsCount} {lowStockItemsCount === 1 ? 'medicine' : 'medicines'}</strong> with stock levels below the minimum threshold ({settings.lowStockThreshold ?? 10}).
                </p>
              </div>
            </div>
            <button 
              onClick={() => {
                setActiveTab('inventory');
                setInventoryFilter('low_stock');
                setInventorySearch('');
              }}
              className="w-full sm:w-auto px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-xs shadow-md shadow-amber-200 transition-all text-center cursor-pointer"
            >
              Filter Low Stock
            </button>
          </motion.div>
        )}
        <AnimatePresence mode="wait">
          {activeTab === 'billing' && (
            <motion.div
              key="billing"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="max-w-5xl mx-auto space-y-6"
            >
              <header className="flex justify-between items-end">
                <div>
                  <h2 className="text-2xl font-bold text-slate-900">New Bill</h2>
                  <p className="text-slate-500">Create and print a customer invoice</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-medium text-slate-400 uppercase tracking-wider">Date</p>
                  <p className="text-lg font-semibold">{new Date().toLocaleDateString()}</p>
                </div>
              </header>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Left Side: Adding Items */}
                <div className="lg:col-span-1 space-y-6">
                  <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
                    <h3 className="font-semibold text-slate-800 flex items-center gap-2">
                       <Plus size={18} className="text-emerald-600" />
                       Add Item
                    </h3>
                    <ItemSearch 
                      inventory={inventory} 
                      onAdd={handleAddItemToBill} 
                      lowStockThreshold={settings.lowStockThreshold ?? 10} 
                    />
                  </div>

                  <div className="bg-emerald-50 p-6 rounded-2xl border border-emerald-100 space-y-4">
                    <h3 className="font-semibold text-emerald-900">Customer Details</h3>
                    <input 
                      type="text" 
                      placeholder="Customer Name (Optional)"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      className="w-full bg-white border border-emerald-200 rounded-xl px-4 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all"
                    />
                  </div>
                </div>

                {/* Right Side: Bill Table */}
                <div className="lg:col-span-2 space-y-6">
                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden min-h-[400px] flex flex-col">
                    <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                      <h3 className="font-semibold text-slate-800">Bill Items</h3>
                      <span className="bg-emerald-100 text-emerald-700 px-3 py-1 rounded-full text-xs font-bold">
                        {currentBillItems.length} ITEMS
                      </span>
                    </div>

                    <div className="flex-1 overflow-auto">
                      <table className="w-full text-left">
                        <thead className="bg-slate-50 text-slate-400 text-xs font-bold uppercase tracking-wider">
                          <tr>
                            <th className="px-6 py-3">Medicine</th>
                            <th className="px-6 py-3">Price</th>
                            <th className="px-6 py-3">Qty</th>
                            <th className="px-6 py-3 text-right">Total</th>
                            <th className="px-6 py-3 w-10"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {currentBillItems.map((item) => (
                            <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                              <td className="px-6 py-4">
                                <p className="font-medium text-slate-800">{item.name}</p>
                                <p className="text-xs text-slate-400 uppercase">{item.priceType} price</p>
                              </td>
                              <td className="px-6 py-4 font-mono text-slate-600">৳{item.price.toFixed(2)}</td>
                              <td className="px-6 py-4 font-mono">{item.quantity}</td>
                              <td className="px-6 py-4 text-right font-bold text-slate-800">৳{item.total.toFixed(2)}</td>
                              <td className="px-6 py-4">
                                <button 
                                  onClick={() => handleRemoveBillItem(item.id)}
                                  className="text-slate-300 hover:text-red-500 transition-colors"
                                >
                                  <Trash2 size={18} />
                                </button>
                              </td>
                            </tr>
                          ))}
                          {currentBillItems.length === 0 && (
                            <tr>
                              <td colSpan={5} className="px-6 py-20 text-center">
                                <Receipt size={48} className="mx-auto text-slate-200 mb-4" />
                                <p className="text-slate-400 font-medium">No items added to bill yet</p>
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>

                    {/* Bill Footer Calculations */}
                    <div className="p-6 bg-slate-50 border-t border-slate-100 space-y-4">
                      <div className="flex gap-4">
                        <div className="flex-1">
                          <label className="block text-xs font-bold text-slate-400 uppercase mb-1">Discount Type</label>
                          <select 
                            value={discountType}
                            onChange={(e) => setDiscountType(e.target.value as any)}
                            className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm"
                          >
                            <option value="percentage">Percentage (%)</option>
                            <option value="flat">Flat Amount (৳)</option>
                          </select>
                        </div>
                        <div className="w-1/3">
                          <label className="block text-xs font-bold text-slate-400 uppercase mb-1">Value</label>
                          <input 
                            type="number"
                            value={discount}
                            onChange={(e) => setDiscount(Number(e.target.value))}
                            className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm"
                          />
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-200 flex justify-between items-center">
                        <div className="space-y-1">
                          <div className="flex gap-4 text-sm text-slate-500 font-semibold font-mono">
                            <span>Subtotal: ৳{subtotal.toFixed(2)}</span>
                            <span>Discount: -৳{discountAmount.toFixed(2)}</span>
                          </div>
                          <div className="text-3xl font-black text-slate-900">৳{totalAmount.toFixed(2)}</div>
                        </div>
                        <div className="flex gap-2">
                          <button 
                            onClick={() => {
                              setCurrentBillItems([]);
                              setCustomerName('');
                              setDiscount(0);
                            }}
                            className="px-6 py-2 rounded-xl text-slate-500 font-semibold hover:bg-slate-200 transition-all"
                          >
                            Clear Bill
                          </button>
                          <button 
                            disabled={currentBillItems.length === 0}
                            onClick={handlePrint}
                            className="px-8 py-3 bg-emerald-600 text-white rounded-xl font-bold shadow-lg shadow-emerald-200 hover:bg-emerald-700 hover:-translate-y-0.5 transition-all flex items-center gap-2 disabled:opacity-50 disabled:translate-y-0"
                          >
                            <Printer size={20} />
                            Print Bill
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'history' && (
            <motion.div
              key="history"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="max-w-6xl mx-auto space-y-6 animate-fade-in"
            >
              <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                  <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Billing History</h2>
                  <p className="text-slate-500">Review past customer transactions and reprint invoices</p>
                </div>
                <div className="flex gap-2 w-full md:w-auto items-center flex-wrap">
                  {history.length > 0 && (
                    <button
                      onClick={() => setIsViewingMonthlySummary(true)}
                      className="px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl font-bold transition-all text-sm flex items-center gap-1.5 cursor-pointer border border-indigo-100"
                    >
                      <TrendingUp size={16} />
                      Monthly Report
                    </button>
                  )}
                  {history.length > 0 && (
                    <button
                      onClick={() => {
                        if (confirm('Are you sure you want to delete all billing history? This action cannot be undone.')) {
                          setHistory([]);
                        }
                      }}
                      className="px-4 py-2 hover:bg-rose-50 text-rose-600 border border-rose-200 rounded-xl font-bold transition-all text-sm flex items-center gap-1.5 cursor-pointer select-none"
                    >
                      <Trash2 size={16} />
                      Clear All History
                    </button>
                  )}
                </div>
              </header>

              {/* Metrics Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4 transition-all hover:shadow-md">
                  <div className="p-3.5 bg-emerald-50 text-emerald-600 rounded-xl">
                    <Banknote size={24} />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Sales</h4>
                    <p className="text-2xl font-black text-slate-800 font-mono">৳{historyMetrics.totalEarnings.toFixed(2)}</p>
                  </div>
                </div>
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4 transition-all hover:shadow-md">
                  <div className="p-3.5 bg-blue-50 text-blue-600 rounded-xl">
                    <Receipt size={24} />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Invoices</h4>
                    <p className="text-2xl font-black text-slate-800">{historyMetrics.totalTransactions}</p>
                  </div>
                </div>
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4 transition-all hover:shadow-md">
                  <div className="p-3.5 bg-indigo-50 text-indigo-600 rounded-xl">
                    <CheckCircle size={24} />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Avg. Invoice Value</h4>
                    <p className="text-2xl font-black text-slate-800 font-mono">৳{historyMetrics.averageValue.toFixed(2)}</p>
                  </div>
                </div>
              </div>

              {/* Monthly Sales Summary Card */}
              {monthlyMetrics.length > 0 && (
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4 transition-all hover:shadow-md">
                  <div className="flex justify-between items-center">
                    <div>
                      <h3 className="text-base font-bold text-slate-800 flex items-center gap-2">
                        <TrendingUp size={18} className="text-indigo-500 animate-pulse" />
                        Monthly Sales Summary
                      </h3>
                      <p className="text-xs text-slate-400">Aggregated billing revenue grouped by calendar month</p>
                    </div>
                    <button
                      onClick={() => setIsViewingMonthlySummary(true)}
                      className="text-xs font-bold text-indigo-600 hover:text-indigo-700 hover:underline flex items-center gap-1 cursor-pointer bg-slate-50 border border-slate-100 hover:bg-slate-100 px-2.5 py-1.5 rounded-lg transition-all"
                    >
                      View Detailed Breakdown &rarr;
                    </button>
                  </div>
                  
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {monthlyMetrics.slice(0, 4).map((m) => {
                      const totalEarnings = historyMetrics.totalEarnings || 1;
                      const percentage = (m.earnings / totalEarnings) * 100;
                      
                      return (
                        <div key={m.key} className="p-4 bg-slate-50/50 rounded-xl border border-slate-100 flex flex-col justify-between space-y-3 hover:bg-slate-50 transition-colors">
                          <div className="flex justify-between items-start">
                            <div>
                              <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-wider block">{m.monthLabel}</span>
                              <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">৳{m.earnings.toFixed(2)}</span>
                            </div>
                            <span className="text-[9px] font-extrabold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded-md border border-indigo-100">
                              {percentage.toFixed(1)}%
                            </span>
                          </div>
                          
                          <div className="space-y-1.5Packed">
                            <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                              <div 
                                className="bg-indigo-500 h-1.5 rounded-full" 
                                style={{ width: `${percentage}%` }}
                              />
                            </div>
                            <div className="flex justify-between text-[11px] text-slate-400 font-semibold font-mono">
                              <span>{m.count} {m.count === 1 ? 'invoice' : 'invoices'}</span>
                              <span>Avg: ৳{m.average.toFixed(1)}</span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Search and Filters */}
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row gap-4 items-center justify-between">
                <div className="relative w-full md:w-96">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                  <input
                    type="text"
                    placeholder="Search by customer or medicine..."
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all font-medium text-slate-700"
                  />
                </div>
                <div className="flex gap-2 bg-slate-100 p-1 rounded-xl w-full md:w-auto self-stretch md:self-auto">
                  <button
                    onClick={() => setHistoryDateFilter('all')}
                    className={cn(
                      "flex-1 md:flex-none px-4 py-1.5 rounded-lg text-sm font-bold transition-all",
                      historyDateFilter === 'all' ? "bg-white shadow-sm text-slate-800" : "text-slate-500 hover:text-slate-700"
                    )}
                  >
                    All Time
                  </button>
                  <button
                    onClick={() => setHistoryDateFilter('today')}
                    className={cn(
                      "flex-1 md:flex-none px-4 py-1.5 rounded-lg text-sm font-bold transition-all",
                      historyDateFilter === 'today' ? "bg-white shadow-sm text-slate-800" : "text-slate-500 hover:text-slate-700"
                    )}
                  >
                    Today
                  </button>
                  <button
                    onClick={() => setHistoryDateFilter('week')}
                    className={cn(
                      "flex-1 md:flex-none px-4 py-1.5 rounded-lg text-sm font-bold transition-all",
                      historyDateFilter === 'week' ? "bg-white shadow-sm text-slate-800" : "text-slate-500 hover:text-slate-700"
                    )}
                  >
                    Last 7 Days
                  </button>
                </div>
              </div>

              {/* Invoices List Table */}
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-slate-400 text-xs font-bold uppercase tracking-wider">
                      <tr>
                        <th className="px-6 py-4">Invoice # / Date</th>
                        <th className="px-6 py-4">Customer Name</th>
                        <th className="px-6 py-4">Items Included</th>
                        <th className="px-6 py-4">Discount</th>
                        <th className="px-6 py-4">Total Amount</th>
                        <th className="px-6 py-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredHistory.map((bill) => {
                        const billDiscountAmount = bill.discountType === 'percentage'
                          ? (bill.subtotal * bill.discount) / 100
                          : bill.discount;

                        return (
                          <tr key={bill.id} className="hover:bg-slate-50/50 transition-colors">
                            <td className="px-6 py-4">
                              <span className="font-mono text-xs font-bold text-slate-400 uppercase tracking-tight block">
                                #{bill.id.slice(0, 8)}
                              </span>
                              <span className="text-sm text-slate-700 font-medium flex items-center gap-1.5 mt-0.5">
                                <Calendar size={13} className="text-slate-400 animate-pulse" />
                                {new Date(bill.date).toLocaleString()}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <span className="font-semibold text-slate-800 block">
                                {bill.customerName || 'Cash Customer'}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <span className="text-xs bg-emerald-50 text-emerald-700 px-2 py-1 rounded-md font-bold inline-block mb-1">
                                {bill.items.length} {bill.items.length === 1 ? 'item' : 'items'}
                              </span>
                              <p className="text-xs text-slate-400 truncate max-w-[200px]" title={bill.items.map(i => `${i.name} (x${i.quantity})`).join(', ')}>
                                {bill.items.map(i => `${i.name} (x${i.quantity})`).join(', ')}
                              </p>
                            </td>
                            <td className="px-6 py-4 text-slate-600 font-mono text-sm">
                              {bill.discount > 0 ? (
                                bill.discountType === 'percentage' ? (
                                  <span>{bill.discount}% (-৳{billDiscountAmount.toFixed(2)})</span>
                                ) : (
                                  <span>-৳{billDiscountAmount.toFixed(2)}</span>
                                )
                              ) : (
                                <span className="text-slate-400 font-sans">-</span>
                              )}
                            </td>
                            <td className="px-6 py-4">
                              <span className="font-bold text-slate-800 font-mono text-base">
                                ৳{bill.totalAmount.toFixed(2)}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <div className="flex justify-end gap-2">
                                <button
                                  onClick={() => setSelectedHistoryBill(bill)}
                                  className="p-2 hover:bg-slate-100 text-slate-500 hover:text-slate-800 rounded-lg transition-all flex items-center gap-1 text-xs font-semibold animate-pulse-subtle"
                                  title="View Invoice Details"
                                >
                                  <Eye size={16} />
                                </button>
                                <button
                                  onClick={() => handlePrint(bill)}
                                  className="p-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-600 hover:text-emerald-700 rounded-lg transition-all flex items-center gap-1 text-xs font-semibold"
                                  title="Reprint Invoice"
                                >
                                  <Printer size={16} />
                                </button>
                                <button
                                  onClick={() => handleDownloadPDF(bill)}
                                  className="p-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-600 hover:text-indigo-700 rounded-lg transition-all flex items-center gap-1 text-xs font-semibold"
                                  title="Download PDF Invoice"
                                >
                                  <Download size={16} />
                                </button>
                                <button
                                  onClick={() => {
                                    if (confirm('Are you sure you want to delete this bill from history?')) {
                                      setHistory(prev => prev.filter(b => b.id !== bill.id));
                                    }
                                  }}
                                  className="p-2 hover:bg-rose-50 text-slate-300 hover:text-rose-500 rounded-lg transition-all"
                                  title="Delete Record"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredHistory.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-6 py-20 text-center">
                            <History size={48} className="mx-auto text-slate-200 mb-4" />
                            <p className="text-slate-400 font-medium">No past invoice logs found</p>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'inventory' && (
            <motion.div
              key="inventory"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="max-w-6xl mx-auto space-y-6"
            >
              <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <div>
                  <h2 className="text-2xl font-bold text-slate-900">Medicine Inventory</h2>
                  <p className="text-slate-500">Manage your medicine stock and prices</p>
                </div>
                <div className="flex gap-2 w-full md:w-auto items-center flex-wrap">
                  <button 
                    onClick={() => setIsViewingAdjustments(true)}
                    className="flex-1 md:flex-none px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold transition-all flex items-center justify-center gap-2 cursor-pointer text-sm"
                  >
                    <ClipboardList size={18} />
                    <span>Adjustment Logs</span>
                    {adjustments.length > 0 && (
                      <span className="bg-slate-200 text-slate-600 font-extrabold px-1.5 py-0.5 rounded text-[10px]">
                        {adjustments.length}
                      </span>
                    )}
                  </button>
                  <ExcelImporter onImport={(items) => {
                    setInventory(prev => [...items, ...prev]);
                    if (currentUser) {
                      items.forEach(async (item) => {
                        await saveMedicineToCloud(currentUser.uid, item).catch(err => console.error(err));
                      });
                    }
                  }} />
                  <button 
                    onClick={() => setIsAddingMedicine(true)}
                    className="flex-1 md:flex-none px-6 py-2.5 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Plus size={18} />
                    Add Medicine
                  </button>
                </div>
              </header>

              {/* Inventory stats grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
                  <div className="p-3 bg-blue-50 text-blue-600 rounded-xl">
                    <Banknote size={20} />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">Valuation (Cost)</span>
                    <span className="text-lg font-bold text-slate-800 font-mono">৳{inventoryStats.totalCost.toFixed(2)}</span>
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
                  <div className="p-3 bg-emerald-50 text-emerald-600 rounded-xl">
                    <Package size={20} />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">Valuation (Retail)</span>
                    <span className="text-lg font-bold text-slate-800 font-mono">৳{inventoryStats.totalValue.toFixed(2)}</span>
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
                  <div className="p-3 bg-purple-50 text-purple-600 rounded-xl">
                    <TrendingUp size={20} />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">Potential Profit</span>
                    <span className="text-lg font-bold text-slate-800 font-mono">৳{inventoryStats.potentialProfit.toFixed(2)}</span>
                  </div>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
                  <div className="p-3 bg-amber-50 text-amber-600 rounded-xl">
                    <Percent size={20} />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">Avg Profit Margin</span>
                    <span className="text-lg font-bold text-slate-800 font-mono">{inventoryStats.avgMargin.toFixed(1)}%</span>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                    <input 
                      type="text" 
                      placeholder="Search inventory by name..."
                      value={inventorySearch}
                      onChange={(e) => setInventorySearch(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-xl pl-10 pr-4 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all text-sm"
                    />
                  </div>
                  <div className="flex bg-slate-100 p-1 rounded-xl shrink-0 self-start sm:self-center">
                    <button 
                      onClick={() => setInventoryFilter('all')}
                      className={cn(
                        "px-4 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer",
                        inventoryFilter === 'all' 
                          ? "bg-white text-emerald-700 shadow-sm" 
                          : "text-slate-500 hover:text-slate-800"
                      )}
                    >
                      All Medicines
                    </button>
                    <button 
                      onClick={() => setInventoryFilter('low_stock')}
                      className={cn(
                        "px-4 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer",
                        inventoryFilter === 'low_stock' 
                          ? "bg-white text-rose-600 shadow-sm" 
                          : "text-slate-500 hover:text-rose-500"
                      )}
                    >
                      Low Stock
                      {lowStockItemsCount > 0 && (
                        <span className="bg-rose-100 text-rose-600 font-bold px-1.5 py-0.5 rounded-full text-[9px] min-w-[18px] text-center">
                          {lowStockItemsCount}
                        </span>
                      )}
                    </button>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-slate-400 text-xs font-bold uppercase tracking-wider">
                      <tr>
                        <th className="px-6 py-4">Medicine Name</th>
                        <th className="px-6 py-4">Cost Price</th>
                        <th className="px-6 py-4">Unit Price</th>
                        <th className="px-6 py-4">Box Price</th>
                        <th className="px-6 py-4">Profit Margin</th>
                        <th className="px-6 py-4">Expiry Date</th>
                        <th className="px-6 py-4">Stock Level</th>
                        <th className="px-6 py-4">Last Updated</th>
                        <th className="px-6 py-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredInventory.map((item) => {
                        const cost = item.costPrice ?? 0;
                        const unitPrice = item.unitPrice;
                        const profitAmt = unitPrice - cost;
                        const marginPct = unitPrice > 0 ? (profitAmt / unitPrice) * 100 : 0;
                        
                        // Expiry calculations
                        let isExpired = false;
                        let isExpiringSoon = false;
                        let daysLeft: number | null = null;
                        if (item.expiryDate) {
                          const expiryDateObj = new Date(item.expiryDate);
                          const today = new Date();
                          today.setHours(0, 0, 0, 0);
                          const diffTime = expiryDateObj.getTime() - today.getTime();
                          daysLeft = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                          isExpired = daysLeft <= 0;
                          isExpiringSoon = daysLeft > 0 && daysLeft <= 120;
                        }
                        
                        return (
                          <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                            <td className="px-6 py-4 font-semibold text-slate-800">{item.name}</td>
                            <td className="px-6 py-4 font-mono text-slate-500">৳{cost.toFixed(2)}</td>
                            <td className="px-6 py-4 font-mono text-emerald-700 font-medium">৳{unitPrice.toFixed(2)}</td>
                            <td className="px-6 py-4 font-mono text-slate-600">৳{item.boxPrice.toFixed(2)}</td>
                            <td className="px-6 py-4">
                              <div className="flex flex-col gap-0.5">
                                <span className={cn(
                                  "inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-extrabold w-fit border",
                                  marginPct > 0 
                                    ? "bg-emerald-50 text-emerald-800 border-emerald-100" 
                                    : marginPct === 0 
                                      ? "bg-slate-50 text-slate-500 border-slate-100" 
                                      : "bg-rose-50 text-rose-800 border-rose-100"
                                )}>
                                  {marginPct > 0 ? '+' : ''}{marginPct.toFixed(1)}%
                                </span>
                                <span className="text-[10px] text-slate-400 font-mono">
                                  Profit: ৳{profitAmt.toFixed(2)}/u
                                </span>
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              {item.expiryDate ? (
                                <div className="flex flex-col gap-1">
                                  <span className="font-mono text-sm font-semibold text-slate-700">
                                    {item.expiryDate}
                                  </span>
                                  {isExpired ? (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-rose-600 bg-rose-50 border border-rose-105 px-2 py-0.5 rounded-md w-fit">
                                      <AlertCircle size={10} className="text-rose-500" />
                                      Expired
                                    </span>
                                  ) : isExpiringSoon ? (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-amber-600 bg-amber-50 border border-amber-105 px-2 py-0.5 rounded-md w-fit animate-pulse" title={`Expiring within 120 days: ${daysLeft} days remaining`}>
                                      <AlertCircle size={10} className="text-amber-500" />
                                      Expiring soon ({daysLeft}d left)
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-600 bg-emerald-50 border border-emerald-105 px-2 py-0.5 rounded-md w-fit">
                                      Safe ({daysLeft}d left)
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400 italic text-sm">&mdash;</span>
                              )}
                            </td>
                            <td className="px-6 py-4">
                              <span className={cn(
                                "inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border",
                                (item.stockQuantity ?? 0) < (settings.lowStockThreshold ?? 10)
                                  ? "bg-rose-50 text-rose-600 border-rose-105"
                                  : "bg-emerald-50 text-emerald-700 border-emerald-105"
                              )}>
                                <span className={cn(
                                  "w-1.5 h-1.5 rounded-full",
                                  (item.stockQuantity ?? 0) < (settings.lowStockThreshold ?? 10)
                                    ? "bg-rose-500 animate-pulse"
                                    : "bg-emerald-500"
                                )}></span>
                                {item.stockQuantity ?? 0} units
                              </span>
                            </td>
                            <td className="px-6 py-4 text-xs text-slate-400 whitespace-nowrap">
                               {new Date(item.lastUpdated).toLocaleDateString()}
                            </td>
                            <td className="px-6 py-4 text-right">
                              <div className="flex justify-end gap-2 text-slate-400 items-center">
                                <button 
                                  onClick={() => setAdjustingMedicine(item)}
                                  className="px-2.5 py-1.5 hover:bg-white hover:text-amber-600 rounded-lg transition-all flex items-center gap-1.5 text-xs font-bold text-slate-400 group/btn cursor-pointer bg-slate-50 border border-slate-100"
                                  title="Log Stock Adjustment"
                                >
                                  <ClipboardList size={14} className="text-slate-400 group-hover/btn:text-amber-600 transition-colors" />
                                  <span className="text-slate-500 group-hover/btn:text-amber-750 font-sans transition-colors">Log</span>
                                </button>
                                <button 
                                  onClick={() => setEditingMedicine(item)}
                                  className="p-2 hover:bg-white hover:text-blue-600 rounded-lg transition-all cursor-pointer border border-transparent hover:border-slate-100"
                                  title="Edit Medicine"
                                >
                                  <Edit2 size={16} />
                                </button>
                                <button 
                                  onClick={() => handleDeleteMedicine(item.id)}
                                  className="p-2 hover:bg-white hover:text-red-500 rounded-lg transition-all cursor-pointer border border-transparent hover:border-slate-100"
                                  title="Delete Medicine"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredInventory.length === 0 && (
                        <tr>
                          <td colSpan={8} className="px-6 py-20 text-center">
                            <Package size={48} className="mx-auto text-slate-200 mb-4" />
                            <p className="text-slate-400 font-medium">No medicines found</p>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'settings' && (
            <motion.div
              key="settings"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="max-w-2xl mx-auto space-y-6"
            >
              <h2 className="text-2xl font-bold text-slate-900">App Settings</h2>
              
              <div className="bg-white p-8 rounded-2xl border border-slate-200 shadow-sm space-y-6">
                <div className="space-y-4">
                  <h3 className="font-semibold text-slate-800 flex items-center gap-2">
                    <Receipt size={18} className="text-emerald-600" />
                    Pharmacy Identity
                  </h3>
                  <div className="grid grid-cols-1 gap-4">
                    <Field 
                      label="Pharmacy Name" 
                      value={settings.pharmacyName} 
                      onChange={(val) => setSettings(s => ({ ...s, pharmacyName: val }))} 
                    />
                    <Field 
                      label="Address" 
                      value={settings.address || ''} 
                      onChange={(val) => setSettings(s => ({ ...s, address: val }))} 
                    />
                    <Field 
                      label="Phone / Support" 
                      value={settings.phone || ''} 
                      onChange={(val) => setSettings(s => ({ ...s, phone: val }))} 
                    />
                    <Field 
                      label="Tax ID / License" 
                      value={settings.taxNumber || ''} 
                      onChange={(val) => setSettings(s => ({ ...s, taxNumber: val }))} 
                    />
                    <Field 
                      label="Low Stock Alert Threshold" 
                      type="number"
                      value={settings.lowStockThreshold !== undefined ? settings.lowStockThreshold.toString() : '10'} 
                      onChange={(val) => setSettings(s => ({ ...s, lowStockThreshold: parseInt(val) >= 0 ? parseInt(val) : 0 }))} 
                      placeholder="e.g. 10"
                    />
                  </div>
                </div>

                <div className="pt-6 border-t border-slate-100">
                  <h3 className="font-semibold text-red-600 flex items-center gap-2 mb-4">
                    <AlertCircle size={18} />
                    Danger Zone
                  </h3>
                  <button 
                    onClick={handleResetApp}
                    className="w-full py-3 border-2 border-red-100 text-red-600 rounded-xl font-bold hover:bg-red-50 transition-all flex items-center justify-center gap-2"
                  >
                    Reset Application Data
                  </button>
                  <p className="mt-2 text-xs text-slate-400 text-center">
                    Warning: This will permanently delete all inventory and settings.
                  </p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* --- Modals & Overlays --- */}
      <AnimatePresence>
        {(isAddingMedicine || editingMedicine) && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                <h3 className="text-xl font-bold text-slate-800">
                  {editingMedicine ? 'Edit Medicine' : 'Add New Medicine'}
                </h3>
                <button onClick={() => { setIsAddingMedicine(false); setEditingMedicine(null); }} className="text-slate-400 hover:text-slate-600">
                  <X size={24} />
                </button>
              </div>
              <MedicineForm 
                initial={editingMedicine || undefined} 
                onSubmit={(data) => {
                  if (editingMedicine) handleUpdateMedicine(editingMedicine.id, data);
                  else handleAddMedicine(data);
                }} 
              />
            </motion.div>
          </div>
        )}

        {selectedHistoryBill && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50 flex-none">
                <div>
                  <h3 className="text-xl font-bold text-slate-800">Invoice Details</h3>
                  <p className="text-xs text-slate-400 uppercase tracking-wider font-mono">ID: {selectedHistoryBill.id}</p>
                </div>
                <button onClick={() => setSelectedHistoryBill(null)} className="text-slate-400 hover:text-slate-600 transition-colors">
                  <X size={24} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-6">
                <div className="grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl">
                  <div>
                    <h5 className="text-[10px] uppercase font-bold text-slate-400">Customer</h5>
                    <p className="font-semibold text-slate-800">{selectedHistoryBill.customerName || 'Cash Customer'}</p>
                  </div>
                  <div>
                    <h5 className="text-[10px] uppercase font-bold text-slate-400">Date/Time</h5>
                    <p className="font-semibold text-slate-800">{new Date(selectedHistoryBill.date).toLocaleString()}</p>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Line Items</h4>
                  <div className="border border-slate-100 rounded-xl overflow-hidden">
                    <table className="w-full text-left">
                      <thead className="bg-slate-50 text-slate-400 text-xs font-bold uppercase">
                        <tr>
                          <th className="px-4 py-2.5">Medicine</th>
                          <th className="px-4 py-2.5">Basis</th>
                          <th className="px-4 py-2.5 text-center">Qty</th>
                          <th className="px-4 py-2.5 text-right font-mono">Price</th>
                          <th className="px-4 py-2.5 text-right font-mono">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {selectedHistoryBill.items.map((item) => (
                          <tr key={item.id}>
                            <td className="px-4 py-3 font-semibold text-slate-800">{item.name}</td>
                            <td className="px-4 py-3 capitalize text-slate-500 text-xs">{item.priceType}</td>
                            <td className="px-4 py-3 text-center text-slate-600">{item.quantity}</td>
                            <td className="px-4 py-3 text-right text-slate-600 font-mono">৳{item.price.toFixed(2)}</td>
                            <td className="px-4 py-3 text-right font-bold text-slate-800 font-mono">৳{item.total.toFixed(2)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="border-t border-slate-100 pt-4 flex justify-end">
                  <div className="w-64 space-y-2 text-sm">
                    <div className="flex justify-between text-slate-500">
                      <span>Subtotal:</span>
                      <span className="font-mono">৳{selectedHistoryBill.subtotal.toFixed(2)}</span>
                    </div>
                    {selectedHistoryBill.discount > 0 && (
                      <div className="flex justify-between text-slate-500">
                        <span>Discount ({selectedHistoryBill.discountType === 'percentage' ? `${selectedHistoryBill.discount}%` : 'flat'}):</span>
                        <span className="font-mono">
                          -৳{(selectedHistoryBill.discountType === 'percentage' 
                            ? (selectedHistoryBill.subtotal * selectedHistoryBill.discount) / 100 
                            : selectedHistoryBill.discount
                          ).toFixed(2)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-lg font-black pt-2 border-t border-slate-100 text-slate-950">
                      <span>Total Amount:</span>
                      <span className="font-mono text-xl text-emerald-700">৳{selectedHistoryBill.totalAmount.toFixed(2)}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-6 border-t border-slate-100 bg-slate-50/50 flex gap-2 justify-end flex-none">
                <button 
                  onClick={() => setSelectedHistoryBill(null)}
                  className="px-5 py-2.5 rounded-xl text-slate-500 font-semibold hover:bg-slate-100 transition-all text-sm cursor-pointer"
                >
                  Close Window
                </button>
                <button 
                  onClick={() => handleDownloadPDF(selectedHistoryBill)}
                  className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold flex items-center gap-2 transition-all text-sm cursor-pointer"
                >
                  <Download size={16} />
                  Download PDF Invoice
                </button>
                <button 
                  onClick={() => {
                    handlePrint(selectedHistoryBill);
                    setSelectedHistoryBill(null);
                  }}
                  className="px-6 py-2.5 bg-emerald-600 text-white rounded-xl font-bold flex items-center gap-2 hover:bg-emerald-700 transition-all text-sm cursor-pointer"
                >
                  <Printer size={16} />
                  Print / Reprint Invoice
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {adjustingMedicine && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden flex flex-col"
            >
              <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                <div>
                  <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                    <ClipboardList className="text-amber-500" size={20} />
                    Adjust Stock
                  </h3>
                  <p className="text-xs text-slate-400 uppercase tracking-wider font-mono mt-0.5">Medicine: {adjustingMedicine.name}</p>
                </div>
                <button onClick={() => setAdjustingMedicine(null)} className="text-slate-400 hover:text-slate-600 transition-colors">
                  <X size={24} />
                </button>
              </div>

              <StockAdjustmentForm 
                medicine={adjustingMedicine}
                onSubmit={(newStock, reason, notes) => {
                  const oldStock = adjustingMedicine.stockQuantity ?? 0;
                  const newAdjustment: StockAdjustment = {
                    id: crypto.randomUUID(),
                    medicineId: adjustingMedicine.id,
                    medicineName: adjustingMedicine.name,
                    oldQuantity: oldStock,
                    newQuantity: newStock,
                    type: reason,
                    timestamp: Date.now()
                  };
                  if (notes && notes.trim()) {
                    newAdjustment.notes = notes.trim();
                  }
                  setAdjustments(prev => {
                    const nextAdjs = [newAdjustment, ...prev];
                    if (currentUser) {
                      saveAdjustmentToCloud(currentUser.uid, newAdjustment).catch(err => console.error(err));
                    }
                    return nextAdjs;
                  });
                  setInventory(prev => {
                    const nextInv = prev.map(m => m.id === adjustingMedicine.id ? { ...m, stockQuantity: newStock, lastUpdated: Date.now() } : m);
                    if (currentUser) {
                      const updatedMed = nextInv.find(m => m.id === adjustingMedicine.id);
                      if (updatedMed) {
                        saveMedicineToCloud(currentUser.uid, updatedMed).catch(err => console.error(err));
                      }
                    }
                    return nextInv;
                  });
                  setAdjustingMedicine(null);
                }}
              />
            </motion.div>
          </div>
        )}

        {isViewingAdjustments && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50 flex-none">
                <div>
                  <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                    <ClipboardList size={22} className="text-slate-600" />
                    Stock Adjustment Logs
                  </h3>
                  <p className="text-xs text-slate-500">Track all manual inventory updates and reasons</p>
                </div>
                <button onClick={() => setIsViewingAdjustments(false)} className="text-slate-400 hover:text-slate-600 transition-colors">
                  <X size={24} />
                </button>
              </div>

              {/* Filters & Search section of history logs */}
              <div className="p-4 bg-slate-50/50 border-b border-slate-100 grid grid-cols-1 md:grid-cols-3 gap-3 flex-none">
                <div className="relative col-span-2">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
                  <input 
                    type="text" 
                    placeholder="Search logs by medicine name..."
                    value={adjustmentSearch}
                    onChange={(e) => setAdjustmentSearch(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-xl pl-9 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all font-sans text-slate-800"
                  />
                  {adjustmentSearch && (
                    <button 
                      onClick={() => setAdjustmentSearch('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div className="relative">
                  <select
                    value={adjustmentReasonFilter}
                    onChange={(e) => setAdjustmentReasonFilter(e.target.value as any)}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all text-slate-705 cursor-pointer appearance-none"
                  >
                    <option value="all">All Reasons</option>
                    <option value="Restock">Restock</option>
                    <option value="Damage">Damage</option>
                    <option value="Correction">Correction</option>
                    <option value="Other">Other</option>
                  </select>
                  <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3 text-slate-400">
                    <ChevronDown size={14} />
                  </div>
                </div>
              </div>

              {/* Table section of logs */}
              <div className="flex-1 overflow-y-auto">
                {filteredAdjustments.length === 0 ? (
                  <div className="px-6 py-20 text-center">
                    <ClipboardList size={48} className="mx-auto text-slate-200 mb-4" />
                    <p className="text-slate-400 font-medium">No adjustment logs found</p>
                    <p className="text-slate-300 text-xs mt-1">
                      {adjustments.length === 0 
                        ? 'Try performing your first manual stock adjustment by clicking "Log" on an inventory item.' 
                        : 'Adjust your search or filter options.'}
                    </p>
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-slate-50 text-slate-400 text-[10px] font-bold uppercase tracking-wider sticky top-0 border-b border-slate-100 z-10">
                      <tr>
                        <th className="px-6 py-3.5">Date & Time</th>
                        <th className="px-6 py-3.5">Medicine Name</th>
                        <th className="px-6 py-3.5">Adjustment Info</th>
                        <th className="px-6 py-3.5">Reason / Type</th>
                        <th className="px-6 py-3.5">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {filteredAdjustments.map((log) => {
                        const changeQty = log.newQuantity - log.oldQuantity;
                        
                        return (
                          <tr key={log.id} className="hover:bg-slate-50/50 transition-colors">
                            <td className="px-6 py-4 text-xs font-mono text-slate-500 whitespace-nowrap">
                              {new Date(log.timestamp).toLocaleString()}
                            </td>
                            <td className="px-6 py-4 font-semibold text-slate-800">
                              {log.medicineName}
                            </td>
                            <td className="px-6 py-4 whitespace-nowrap">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs text-slate-400">{log.oldQuantity} &rarr;</span>
                                <span className="font-mono text-sm font-bold text-slate-800">{log.newQuantity}</span>
                                {changeQty > 0 ? (
                                  <span className="inline-flex items-center text-[11px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded-md">
                                    +{changeQty}
                                  </span>
                                ) : changeQty < 0 ? (
                                  <span className="inline-flex items-center text-[11px] font-bold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded-md">
                                    {changeQty}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center text-[11px] text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-md">
                                    0
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-6 py-4">
                              <span className={cn(
                                "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold border",
                                log.type === 'Restock' 
                                  ? "bg-emerald-50 text-emerald-700 border-emerald-100" 
                                  : log.type === 'Damage' 
                                    ? "bg-rose-50 text-rose-700 border-rose-100" 
                                    : log.type === 'Correction' 
                                      ? "bg-amber-50 text-amber-700 border-amber-100" 
                                      : "bg-slate-50 text-slate-600 border-slate-100"
                              )}>
                                {log.type}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-xs text-slate-550 max-w-xs break-words">
                              {log.notes ? log.notes : <span className="text-slate-300 italic">No comments</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Bottom bar */}
              <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex gap-2 justify-between flex-none items-center">
                <span className="text-xs text-slate-400 font-mono">
                  Showing {filteredAdjustments.length} of {adjustments.length} logged events
                </span>
                <div className="flex gap-2">
                  {adjustments.length > 0 && (
                    <button 
                      onClick={() => {
                        if (confirm('Are you sure you want to clear the entire adjustment logs history? This will only erase adjustment records, your medicine stock levels are unaffected.')) {
                          setAdjustments([]);
                        }
                      }}
                      className="px-4 py-2 rounded-xl text-xs font-bold text-red-500 hover:bg-rose-50 hover:text-red-650 transition-all cursor-pointer border border-transparent hover:border-red-100"
                    >
                      Clear Log History
                    </button>
                  )}
                  <button 
                    onClick={() => setIsViewingAdjustments(false)}
                    className="px-5 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl font-bold text-sm transition-all cursor-pointer shadow-sm animate-none"
                  >
                    Done
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}

        {isViewingMonthlySummary && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm">
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50 flex-none">
                <div>
                  <h3 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                    <TrendingUp size={22} className="text-indigo-600 animate-pulse" />
                    Monthly Revenue Analytics
                  </h3>
                  <p className="text-xs text-slate-500">Grouped historical performance and monthly sales trends</p>
                </div>
                <button onClick={() => setIsViewingMonthlySummary(false)} className="text-slate-400 hover:text-slate-600 transition-colors">
                  <X size={24} />
                </button>
              </div>

              {/* Quick stats grid inside modal */}
              <div className="p-6 bg-slate-50/30 border-b border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-4 flex-none">
                <div className="bg-white p-4 rounded-xl border border-slate-150 shadow-sm">
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest block">Total Revenue</span>
                  <span className="text-xl font-black text-indigo-700 font-mono mt-1 block">
                    ৳{historyMetrics.totalEarnings.toFixed(2)}
                  </span>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-150 shadow-sm">
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest block">Total Months Active</span>
                  <span className="text-xl font-black text-slate-800 font-mono mt-1 block">
                    {monthlyMetrics.length} {monthlyMetrics.length === 1 ? 'Month' : 'Months'}
                  </span>
                </div>
                <div className="bg-white p-4 rounded-xl border border-slate-150 shadow-sm">
                  <span className="text-[10px] font-extrabold text-slate-400 uppercase tracking-widest block">Average Earnings / Mo</span>
                  <span className="text-xl font-black text-emerald-700 font-mono mt-1 block">
                    ৳{(monthlyMetrics.length > 0 ? historyMetrics.totalEarnings / monthlyMetrics.length : 0).toFixed(2)}
                  </span>
                </div>
              </div>

              {/* Scrollable list of monthly summaries */}
              <div className="flex-1 overflow-y-auto p-6 space-y-4">
                {monthlyMetrics.length === 0 ? (
                  <div className="py-16 text-center">
                    <TrendingUp size={48} className="mx-auto text-slate-200 mb-4" />
                    <p className="text-slate-400 font-medium">No sales data available yet</p>
                    <p className="text-slate-300 text-xs mt-1">Create bills or finalize sales to view your monthly breakdown.</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Month-on-Month Trends</h4>
                    <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white">
                      {monthlyMetrics.map((m, idx) => {
                        const maxMonthVal = Math.max(...monthlyMetrics.map(x => x.earnings), 1);
                        const scalePct = (m.earnings / maxMonthVal) * 100;
                        
                        // Calculate percentage change to previous month if exists
                        const nextMonth = monthlyMetrics[idx + 1];
                        let percentChange: number | null = null;
                        if (nextMonth && nextMonth.earnings > 0) {
                          percentChange = ((m.earnings - nextMonth.earnings) / nextMonth.earnings) * 100;
                        }

                        return (
                          <div key={m.key} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/50 transition-colors">
                            <div className="flex-1 min-w-[150px]">
                              <span className="font-semibold text-slate-800 text-base">{m.monthLabel}</span>
                              <div className="flex items-center gap-2 mt-1.5 text-xs text-slate-400 font-semibold">
                                <span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded-lg font-mono text-[10px]">
                                  {m.count} {m.count === 1 ? 'Invoice' : 'Invoices'}
                                </span>
                                <span>&bull;</span>
                                <span>Avg: <strong className="font-mono text-slate-600 font-medium">৳{m.average.toFixed(2)}</strong></span>
                              </div>
                            </div>

                            <div className="flex-1 max-w-[160px] space-y-1">
                              <div className="flex justify-between text-[10px] text-slate-400 font-bold">
                                <span>Relative share: {scalePct.toFixed(0)}%</span>
                              </div>
                              <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                                <div 
                                  className="bg-indigo-500 h-1.5 rounded-full transition-all duration-500" 
                                  style={{ width: `${scalePct}%` }}
                                />
                              </div>
                            </div>

                            <div className="text-right flex flex-col items-end min-w-[120px] justify-center">
                              <span className="text-lg font-black text-slate-800 font-mono">৳{m.earnings.toFixed(2)}</span>
                              {percentChange !== null && (
                                <span className={cn(
                                  "inline-flex items-center text-[10px] font-extrabold mt-1 px-1.5 py-0.5 rounded-md border",
                                  percentChange > 0 
                                    ? "bg-emerald-50 text-emerald-800 border-emerald-100" 
                                    : percentChange < 0 
                                      ? "bg-rose-50 text-rose-800 border-rose-100" 
                                      : "bg-slate-50 text-slate-500 border-slate-100"
                                )}>
                                  {percentChange > 0 ? '▲ +' : percentChange < 0 ? '▼ ' : ''}
                                  {percentChange.toFixed(1)}% MoM
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Modal footer */}
              <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex justify-end gap-2 flex-none">
                <button 
                  onClick={() => setIsViewingMonthlySummary(false)}
                  className="px-6 py-2.5 bg-slate-800 hover:bg-slate-950 text-white rounded-xl font-bold text-sm transition-all cursor-pointer shadow-sm select-none"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* --- Print Overlay (Only visible when printing) --- */}
      <div className="print-only bg-white p-10 font-sans text-slate-900 overflow-visible">
        <header className="flex justify-between border-b-2 border-slate-800 pb-8 mb-8">
          <div>
            <h1 className="text-4xl font-black uppercase tracking-tight">{settings.pharmacyName}</h1>
            <p className="text-slate-600 mt-1">{settings.address}</p>
            <p className="text-slate-600">{settings.phone}</p>
          </div>
          <div className="text-right">
            <h2 className="text-2xl font-bold text-slate-400 uppercase tracking-widest">Invoice</h2>
            <p className="mt-4 font-bold"># {billToDisplay.id === 'draft' ? Date.now().toString().slice(-6) : billToDisplay.id.slice(0, 8).toUpperCase()}</p>
            <p className="text-slate-500">{new Date(billToDisplay.date).toLocaleDateString()}</p>
          </div>
        </header>

        <div className="grid grid-cols-2 gap-8 mb-8">
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase mb-2">Billed To</p>
            <p className="text-xl font-bold">{billToDisplay.customerName || 'Cash Customer'}</p>
          </div>
          <div className="text-right">
             <p className="text-xs font-bold text-slate-400 uppercase mb-2">License/Tax ID</p>
             <p className="font-mono text-sm">{settings.taxNumber || 'N/A'}</p>
          </div>
        </div>

        <table className="w-full text-left mb-8">
          <thead>
            <tr className="border-b-2 border-slate-800 text-sm font-bold uppercase">
              <th className="py-4">Description</th>
              <th className="py-4 text-center">Type</th>
              <th className="py-4 text-center">Qty</th>
              <th className="py-4 text-right">Price</th>
              <th className="py-4 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {billToDisplay.items.map((item) => (
              <tr key={item.id} className="text-lg">
                <td className="py-4 font-semibold">{item.name}</td>
                <td className="py-4 text-center capitalize">{item.priceType}</td>
                <td className="py-4 text-center">{item.quantity}</td>
                <td className="py-4 text-right font-mono">৳{item.price.toFixed(2)}</td>
                <td className="py-4 text-right font-bold">৳{item.total.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex justify-end pt-8 border-t-2 border-slate-800">
          <div className="w-64 space-y-3">
            <div className="flex justify-between text-slate-500">
              <span className="font-medium">Subtotal:</span>
              <span className="font-mono">৳{billToDisplay.subtotal.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-slate-500">
              <span className="font-medium">Discount:</span>
              <span className="font-mono">-৳{displayDiscountAmount.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-3xl font-black pt-4 border-t border-slate-200">
              <span>Total:</span>
              <span>৳{billToDisplay.totalAmount.toFixed(2)}</span>
            </div>
          </div>
        </div>

        <footer className="mt-20 text-center text-slate-400 italic">
          <p>Thank you for choosing {settings.pharmacyName}!</p>
          <p className="text-xs mt-2 font-not-italic opacity-50">This is a system generated bill.</p>
        </footer>
      </div>
    </div>
  );
}

// --- Subcomponents ---

function NavButton({ active, onClick, icon, label }: { active: boolean, onClick: () => void, icon: React.ReactNode, label: string }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-200 font-semibold group",
        active 
          ? "bg-emerald-50 text-emerald-700 shadow-sm" 
          : "text-slate-500 hover:bg-slate-50 hover:text-slate-800"
      )}
    >
      <span className={cn(
        "transition-colors",
        active ? "text-emerald-600" : "text-slate-400 group-hover:text-slate-600"
      )}>
        {icon}
      </span>
      {label}
    </button>
  );
}

function ItemSearch({ inventory, onAdd, lowStockThreshold = 10 }: { inventory: Medicine[], onAdd: (item: BillItem) => void, lowStockThreshold?: number }) {
  const [query, setQuery] = useState('');
  const [selectedMed, setSelectedMed] = useState<Medicine | null>(null);
  const [priceType, setPriceType] = useState<'unit' | 'box'>('unit');
  const [customPrice, setCustomPrice] = useState<string>('');
  const [quantity, setQuantity] = useState(1);
  const [showResults, setShowResults] = useState(false);

  const results = useMemo(() => {
    if (!query) return [];
    return inventory.filter(m => m.name.toLowerCase().includes(query.toLowerCase())).slice(0, 5);
  }, [query, inventory]);

  const searchRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setShowResults(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (selectedMed) {
      setCustomPrice(priceType === 'unit' ? selectedMed.unitPrice.toString() : selectedMed.boxPrice.toString());
    }
  }, [priceType, selectedMed]);

  const handleAdd = () => {
    if (!selectedMed) return;
    const price = parseFloat(customPrice);
    if (isNaN(price)) return;

    onAdd({
      id: crypto.randomUUID(),
      medicineId: selectedMed.id,
      name: selectedMed.name,
      priceType,
      price,
      quantity,
      total: price * quantity
    });

    // Reset
    setQuery('');
    setSelectedMed(null);
    setQuantity(1);
  };

  return (
    <div className="space-y-4" ref={searchRef}>
      <div className="relative">
        <label className="block text-xs font-bold text-slate-400 uppercase mb-1">Search Medicine</label>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
          <input 
            type="text"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setShowResults(true); }}
            placeholder="Type name..."
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2 focus:ring-2 focus:ring-emerald-500 focus:outline-none transition-all"
          />
        </div>
        
        {showResults && results.length > 0 && (
          <div className="absolute z-10 w-full mt-1 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden py-1">
            {results.map(res => (
              <button 
                key={res.id}
                onClick={() => { setSelectedMed(res); setQuery(res.name); setShowResults(false); }}
                className="w-full text-left px-4 py-3 hover:bg-slate-50 flex justify-between items-center group cursor-pointer"
              >
                <div className="flex flex-col">
                  <span className="font-semibold text-slate-700 group-hover:text-emerald-700">{res.name}</span>
                  <span className={cn(
                    "text-[10px] font-bold uppercase mt-0.5",
                    (res.stockQuantity ?? 0) < lowStockThreshold 
                      ? "text-rose-500" 
                      : "text-slate-400"
                  )}>
                    Stock: {res.stockQuantity ?? 0} left
                  </span>
                </div>
                <span className="text-xs text-slate-400 group-hover:text-slate-600 font-mono">৳{res.unitPrice.toFixed(2)} / unit</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {selectedMed && (
        <motion.div 
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: 'auto' }}
          className="space-y-4 overflow-hidden pt-2"
        >
          <div className={cn(
            "p-3 rounded-xl border flex items-center justify-between text-xs font-medium",
            (selectedMed.stockQuantity ?? 0) < lowStockThreshold
              ? "bg-rose-50 border-rose-100 text-rose-800"
              : "bg-emerald-50 border-emerald-100 text-emerald-800"
          )}>
            <span>Available Stock: <strong className="font-mono">{selectedMed.stockQuantity ?? 0}</strong> units</span>
            {(selectedMed.stockQuantity ?? 0) < lowStockThreshold && (
              <span className="bg-rose-100 text-rose-700 px-1.5 py-0.5 rounded font-bold text-[10px]">LOW STOCK</span>
            )}
          </div>

          <div className="flex gap-4">
            <div className="flex-1">
              <label className="block text-xs font-bold text-slate-400 uppercase mb-1">Price Basis</label>
              <div className="grid grid-cols-2 bg-slate-100 p-1 rounded-xl">
                 <button 
                  onClick={() => setPriceType('unit')}
                  className={cn("py-1 rounded-lg text-sm font-bold transition-all", priceType === 'unit' ? "bg-white shadow-sm text-emerald-700" : "text-slate-500")}
                 >Unit</button>
                 <button 
                  onClick={() => setPriceType('box')}
                  className={cn("py-1 rounded-lg text-sm font-bold transition-all", priceType === 'box' ? "bg-white shadow-sm text-emerald-700" : "text-slate-500")}
                 >Box</button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-400 uppercase mb-1">Price (৳)</label>
              <input 
                type="number" 
                value={customPrice}
                onChange={(e) => setCustomPrice(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-400 uppercase mb-1">Quantity</label>
              <input 
                type="number" 
                min="1"
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, parseInt(e.target.value) || 1))}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-mono"
              />
            </div>
          </div>

          {quantity > (selectedMed.stockQuantity ?? 0) && (
            <div className="text-amber-600 font-bold text-[11px] flex items-center gap-1.5 bg-amber-50 p-2.5 rounded-lg border border-amber-100">
              <AlertCircle size={14} className="shrink-0" />
              Warning: Quantity exceeds current stock level!
            </div>
          )}

          <button 
            onClick={handleAdd}
            className="w-full bg-slate-900 text-white py-3 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-emerald-600 transition-all shadow-lg"
          >
            <Plus size={18} />
            Add to Bill
          </button>
        </motion.div>
      )}
    </div>
  );
}

function MedicineForm({ initial, onSubmit }: { initial?: Medicine, onSubmit: (data: any) => void }) {
  const [name, setName] = useState(initial?.name || '');
  const [costPrice, setCostPrice] = useState(initial?.costPrice !== undefined ? initial.costPrice.toString() : '0');
  const [unitPrice, setUnitPrice] = useState(initial?.unitPrice?.toString() || '');
  const [boxPrice, setBoxPrice] = useState(initial?.boxPrice?.toString() || '');
  const [stockQuantity, setStockQuantity] = useState(initial?.stockQuantity !== undefined ? initial.stockQuantity.toString() : '0');
  const [expiryDate, setExpiryDate] = useState(initial?.expiryDate || '');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !unitPrice || !boxPrice) return;
    const medPayload: any = {
      name: name.trim(),
      costPrice: parseFloat(costPrice) >= 0 ? parseFloat(costPrice) : 0,
      unitPrice: parseFloat(unitPrice),
      boxPrice: parseFloat(boxPrice),
      stockQuantity: parseInt(stockQuantity) >= 0 ? parseInt(stockQuantity) : 0,
    };
    if (expiryDate && expiryDate.trim()) {
      medPayload.expiryDate = expiryDate.trim();
    }
    onSubmit(medPayload);
  };

  return (
    <form onSubmit={handleSubmit} className="p-6 space-y-4">
      <Field label="Medicine Name" value={name} onChange={setName} placeholder="e.g. Paracetamol 500mg" />
      <div className="grid grid-cols-3 gap-3">
        <Field label="Cost Price (৳)" value={costPrice} type="number" onChange={setCostPrice} placeholder="0.00" />
        <Field label="Unit Price (৳)" value={unitPrice} type="number" onChange={setUnitPrice} placeholder="0.00" />
        <Field label="Box Price (৳)" value={boxPrice} type="number" onChange={setBoxPrice} placeholder="0.00" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Stock Quantity" value={stockQuantity} type="number" onChange={setStockQuantity} placeholder="e.g. 50" />
        <Field label="Expiry Date" value={expiryDate} type="date" onChange={setExpiryDate} placeholder="YYYY-MM-DD" />
      </div>
      <button className="w-full bg-emerald-600 text-white py-4 rounded-xl font-bold shadow-lg shadow-emerald-200 mt-4 hover:bg-emerald-700 transition-all select-none cursor-pointer">
        {initial ? 'Update Medicine' : 'Add to Inventory'}
      </button>
    </form>
  );
}

function StockAdjustmentForm({ 
  medicine, 
  onSubmit 
}: { 
  medicine: Medicine; 
  onSubmit: (newStock: number, reason: 'Restock' | 'Damage' | 'Correction' | 'Other', notes: string) => void;
}) {
  const currentQuantity = medicine.stockQuantity ?? 0;
  const [newQuantityStr, setNewQuantityStr] = useState(currentQuantity.toString());
  const [reason, setReason] = useState<'Restock' | 'Damage' | 'Correction' | 'Other'>('Restock');
  const [notes, setNotes] = useState('');

  const newQuantity = parseInt(newQuantityStr) >= 0 ? parseInt(newQuantityStr) : 0;
  const diff = newQuantity - currentQuantity;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit(newQuantity, reason, notes);
  };

  return (
    <form onSubmit={handleSubmit} className="p-6 space-y-4">
      <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 flex items-center justify-between text-sm">
        <div>
          <span className="text-slate-400 block text-xs font-bold uppercase">Current Stock</span>
          <span className="text-lg font-black font-mono text-slate-800">{currentQuantity} units</span>
        </div>
        
        <div className="text-right">
          <span className="text-slate-400 block text-xs font-bold uppercase">Stock Change</span>
          {diff > 0 ? (
            <span className="inline-flex items-center gap-1 text-emerald-600 font-extrabold text-sm bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-100">
              +{diff} units
            </span>
          ) : diff < 0 ? (
            <span className="inline-flex items-center gap-1 text-rose-600 font-extrabold text-sm bg-rose-50 px-2 py-0.5 rounded-lg border border-rose-100">
              {diff} units
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-slate-500 font-bold text-sm bg-slate-100 px-2 py-0.5 rounded-lg border border-slate-200">
              No change
            </span>
          )}
        </div>
      </div>

      <div className="space-y-1 bg-slate-50/50 p-4 rounded-xl border border-slate-100">
        <label className="block text-xs font-bold text-slate-400 uppercase mb-1">New Stock Quantity</label>
        <input 
          type="number"
          min="0"
          value={newQuantityStr}
          onChange={(e) => setNewQuantityStr(e.target.value)}
          placeholder="e.g. 50"
          className="w-full bg-white border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all text-slate-800 font-mono text-lg font-bold"
          required
        />
      </div>

      <div className="space-y-1">
        <label className="block text-xs font-bold text-slate-400 uppercase">Reason for Adjustment</label>
        <select 
          value={reason}
          onChange={(e) => setReason(e.target.value as any)}
          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all text-slate-805 font-semibold text-sm cursor-pointer"
        >
          <option value="Restock">Restock (+)</option>
          <option value="Damage">Damage (-)</option>
          <option value="Correction">Correction (+/-)</option>
          <option value="Other">Other</option>
        </select>
      </div>

      <div className="space-y-1">
        <label className="block text-xs font-bold text-slate-400 uppercase">Notes / Correction Details</label>
        <textarea 
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="e.g. Received new shipment of 20 units or discarded expired supply..."
          className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all text-slate-800 text-sm h-24 resize-none"
        />
      </div>

      <button className="w-full bg-emerald-600 hover:bg-emerald-700 text-white py-4 rounded-xl font-bold shadow-lg shadow-emerald-200/50 mt-4 transition-all cursor-pointer">
        Save Stock Adjustment
      </button>
    </form>
  );
}

function Field({ label, value, onChange, type = 'text', placeholder }: { label: string, value: string, onChange: (v: string) => void, type?: string, placeholder?: string }) {
  return (
    <div className="space-y-1">
      <label className="block text-xs font-bold text-slate-400 uppercase">{label}</label>
      <input 
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all text-slate-800"
      />
    </div>
  );
}

function ExcelImporter({ onImport }: { onImport: (items: Medicine[]) => void }) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        const data = XLSX.utils.sheet_to_json(ws) as any[];

        const cleanPrice = (val: any) => {
          if (typeof val === 'number') return val;
          if (!val) return 0;
          // Remove any non-numeric characters except decimals
          const cleaned = val.toString().replace(/[^0-9.]/g, '');
          return parseFloat(cleaned) || 0;
        };

        const parseQuantity = (val: any) => {
          if (typeof val === 'number') return val;
          if (!val) return 0;
          const cleaned = val.toString().replace(/[^0-9]/g, '');
          return parseInt(cleaned) || 0;
        };

        const parseExpiryDate = (val: any) => {
          if (!val) return undefined;
          if (typeof val === 'number') {
            const date = new Date((val - (25567 + 2)) * 86400 * 1000);
            return date.toISOString().split('T')[0];
          }
          const str = val.toString().trim();
          if (!str) return undefined;
          try {
            const date = new Date(str);
            if (!isNaN(date.getTime())) {
              return date.toISOString().split('T')[0];
            }
          } catch (e) {}
          return str;
        };

        const newItems: Medicine[] = data.map((row: any) => {
          // Normalize keys to find matches more easily
          const rowKeys = Object.keys(row);
          const findVal = (possibleNames: string[]) => {
            const match = rowKeys.find(k => 
              possibleNames.some(name => k.toLowerCase().replace(/[\s_]/g, '') === name.toLowerCase().replace(/[\s_]/g, ''))
            );
            return match ? row[match] : null;
          };

          const expDate = parseExpiryDate(findVal(['Expiry Date', 'ExpiryDate', 'Expiry', 'Expiration', 'ExpDate', 'Expiry Date (YYYY-MM-DD)', 'Exp. Date']));
          const item: Medicine = {
            id: crypto.randomUUID(),
            name: findVal(['Medicine Name', 'Name', 'Medicine', 'Item'])?.toString() || 'Unknown',
            costPrice: cleanPrice(findVal(['Cost Price', 'Cost', 'CostPrice', 'CostRate', 'Purchase Price', 'Unit Cost'])),
            unitPrice: cleanPrice(findVal(['Unit Price', 'Price', 'UnitPrice', 'Rate'])),
            boxPrice: cleanPrice(findVal(['Box Price', 'BoxPrice', 'Total Rate'])),
            stockQuantity: parseQuantity(findVal(['Stock Quantity', 'Stock', 'Quantity', 'Qty', 'StockQuantity'])),
            lastUpdated: Date.now()
          };
          if (expDate) {
            item.expiryDate = expDate;
          }
          return item;
        });

        onImport(newItems);
        alert(`Successfully imported ${newItems.length} items!`);
      } catch (err) {
        console.error(err);
        alert('Failed to parse Excel file. Ensure columns are "Medicine Name", "Unit Price", "Box Price".');
      }
    };
    reader.readAsBinaryString(file);
  };

  return (
    <>
      <input 
        type="file" 
        ref={fileInputRef} 
        onChange={handleFileUpload} 
        accept=".xlsx, .xls, .csv" 
        className="hidden" 
      />
      <button 
        onClick={() => fileInputRef.current?.click()}
        className="px-4 py-2 border-2 border-slate-200 text-slate-600 rounded-xl font-bold hover:bg-slate-100 flex items-center gap-2 transition-all"
      >
        <Upload size={18} />
        Import Excel
      </button>
    </>
  );
}
