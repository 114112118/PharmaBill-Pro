/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { 
  TrendingUp, 
  DollarSign, 
  Receipt, 
  ShoppingBag, 
  Award, 
  Download, 
  BarChart3,
  Sparkles
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell
} from 'recharts';
import * as XLSX from 'xlsx';
import { Bill } from './types';

interface ReportsViewProps {
  bills: Bill[];
  onAddSampleBills: () => void;
  currencySymbol?: string;
}

type TimeRange = '7days' | '14days' | '30days' | 'all';
type TopMetric = 'quantity' | 'revenue';

export default function ReportsView({ bills, onAddSampleBills, currencySymbol = '$' }: ReportsViewProps) {
  const [timeRange, setTimeRange] = useState<TimeRange>('14days');
  const [topMetric, setTopMetric] = useState<TopMetric>('revenue');

  // Filter bills by time range
  const filteredBills = useMemo(() => {
    if (timeRange === 'all') return bills;

    const now = Date.now();
    const days = timeRange === '7days' ? 7 : timeRange === '14days' ? 14 : 30;
    const cutoff = now - days * 24 * 60 * 60 * 1000;

    return bills.filter(b => b.date >= cutoff);
  }, [bills, timeRange]);

  // Aggregate daily revenue
  const dailyRevenueData = useMemo(() => {
    const map = new Map<string, { dateStr: string; timestamp: number; revenue: number; billsCount: number }>();

    // If using 7, 14 or 30 days, ensure all days in the range have an entry
    if (timeRange !== 'all') {
      const daysCount = timeRange === '7days' ? 7 : timeRange === '14days' ? 14 : 30;
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      for (let i = daysCount - 1; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        const key = d.toISOString().split('T')[0];
        const dateStr = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
        map.set(key, { dateStr, timestamp: d.getTime(), revenue: 0, billsCount: 0 });
      }
    }

    filteredBills.forEach(b => {
      const d = new Date(b.date);
      const key = d.toISOString().split('T')[0];
      const dateStr = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

      const existing = map.get(key);
      if (existing) {
        existing.revenue += b.totalAmount;
        existing.billsCount += 1;
      } else {
        map.set(key, {
          dateStr,
          timestamp: new Date(key).getTime(),
          revenue: b.totalAmount,
          billsCount: 1
        });
      }
    });

    return Array.from(map.values())
      .sort((a, b) => a.timestamp - b.timestamp)
      .map(item => ({
        ...item,
        revenue: Math.round(item.revenue * 100) / 100
      }));
  }, [filteredBills, timeRange]);

  // Aggregate top selling medicines
  const medicineSalesData = useMemo(() => {
    const map = new Map<string, { name: string; quantity: number; revenue: number; ordersCount: number }>();

    filteredBills.forEach(bill => {
      bill.items.forEach(item => {
        const key = item.medicineId || item.name.toLowerCase().trim();
        const existing = map.get(key);
        if (existing) {
          existing.quantity += item.quantity;
          existing.revenue += item.total;
          existing.ordersCount += 1;
        } else {
          map.set(key, {
            name: item.name,
            quantity: item.quantity,
            revenue: item.total,
            ordersCount: 1
          });
        }
      });
    });

    const list = Array.from(map.values()).map(m => ({
      ...m,
      revenue: Math.round(m.revenue * 100) / 100
    }));

    return list.sort((a, b) => 
      topMetric === 'revenue' ? b.revenue - a.revenue : b.quantity - a.quantity
    );
  }, [filteredBills, topMetric]);

  // Top 7 for bar chart
  const topMedicinesChartData = useMemo(() => {
    return medicineSalesData.slice(0, 7);
  }, [medicineSalesData]);

  // Key performance indicators
  const totalRevenue = useMemo(() => {
    return filteredBills.reduce((acc, b) => acc + b.totalAmount, 0);
  }, [filteredBills]);

  const totalBills = filteredBills.length;
  const avgOrderValue = totalBills > 0 ? totalRevenue / totalBills : 0;
  
  const totalItemsSold = useMemo(() => {
    return filteredBills.reduce((acc, b) => {
      return acc + b.items.reduce((sum, item) => sum + item.quantity, 0);
    }, 0);
  }, [filteredBills]);

  const topMedicine = medicineSalesData[0];

  // Export report to Excel
  const handleExportReport = () => {
    if (bills.length === 0) return;

    // Sheet 1: Daily Revenue
    const dailyData = dailyRevenueData.map(d => ({
      Date: d.dateStr,
      'Revenue ($)': d.revenue,
      'Number of Invoices': d.billsCount
    }));

    // Sheet 2: Medicine Performance
    const medData = medicineSalesData.map((m, idx) => ({
      Rank: idx + 1,
      'Medicine Name': m.name,
      'Quantity Sold': m.quantity,
      'Total Sales ($)': m.revenue,
      'Times Billed': m.ordersCount
    }));

    const wb = XLSX.utils.book_new();
    const wsDaily = XLSX.utils.json_to_sheet(dailyData);
    const wsMed = XLSX.utils.json_to_sheet(medData);

    XLSX.utils.book_append_sheet(wb, wsDaily, 'Daily Revenue');
    XLSX.utils.book_append_sheet(wb, wsMed, 'Top Medicines');

    XLSX.writeFile(wb, `PharmaBill_Report_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  // Color palette for charts
  const BAR_COLORS = ['#059669', '#10b981', '#34d399', '#0d9488', '#14b8a6', '#2dd4bf', '#0284c7'];

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      {/* Header */}
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold text-slate-900">Sales & Revenue Reports</h2>
            <span className="bg-emerald-100 text-emerald-800 text-xs px-2.5 py-0.5 rounded-full font-semibold">
              Live Analytics
            </span>
          </div>
          <p className="text-slate-500 text-sm mt-0.5">
            Visualize daily revenue, order volume, and top-selling pharmaceutical products
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Time Filter Buttons */}
          <div className="flex bg-slate-100 p-1 rounded-xl text-xs font-semibold text-slate-600">
            <button
              onClick={() => setTimeRange('7days')}
              className={`px-3 py-1.5 rounded-lg transition-all ${timeRange === '7days' ? 'bg-white text-emerald-700 shadow-xs' : 'hover:text-slate-900'}`}
            >
              7 Days
            </button>
            <button
              onClick={() => setTimeRange('14days')}
              className={`px-3 py-1.5 rounded-lg transition-all ${timeRange === '14days' ? 'bg-white text-emerald-700 shadow-xs' : 'hover:text-slate-900'}`}
            >
              14 Days
            </button>
            <button
              onClick={() => setTimeRange('30days')}
              className={`px-3 py-1.5 rounded-lg transition-all ${timeRange === '30days' ? 'bg-white text-emerald-700 shadow-xs' : 'hover:text-slate-900'}`}
            >
              30 Days
            </button>
            <button
              onClick={() => setTimeRange('all')}
              className={`px-3 py-1.5 rounded-lg transition-all ${timeRange === 'all' ? 'bg-white text-emerald-700 shadow-xs' : 'hover:text-slate-900'}`}
            >
              All Time
            </button>
          </div>

          <button
            onClick={handleExportReport}
            disabled={filteredBills.length === 0}
            className="px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl font-semibold text-xs hover:bg-slate-50 transition-all flex items-center gap-1.5 shadow-xs disabled:opacity-40"
          >
            <Download size={15} />
            Export Excel
          </button>

          <button
            onClick={onAddSampleBills}
            className="px-4 py-2 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl font-semibold text-xs hover:bg-emerald-100 transition-all flex items-center gap-1.5"
            title="Populate test invoices to view comprehensive charts"
          >
            <Sparkles size={15} className="text-emerald-600" />
            + Sample Data
          </button>
        </div>
      </header>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Revenue */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Revenue</p>
            <h3 className="text-2xl font-black text-slate-900 mt-1">
              {currencySymbol}{totalRevenue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </h3>
            <p className="text-xs text-emerald-600 font-medium mt-1 flex items-center gap-1">
              <TrendingUp size={13} />
              Across {totalBills} {totalBills === 1 ? 'invoice' : 'invoices'}
            </p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <DollarSign size={24} />
          </div>
        </div>

        {/* Total Invoices */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Bills Issued</p>
            <h3 className="text-2xl font-black text-slate-900 mt-1">
              {totalBills}
            </h3>
            <p className="text-xs text-slate-500 font-medium mt-1">
              {totalItemsSold} total items sold
            </p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Receipt size={24} />
          </div>
        </div>

        {/* Avg Order Value */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Avg Invoice Value</p>
            <h3 className="text-2xl font-black text-slate-900 mt-1">
              {currencySymbol}{avgOrderValue.toFixed(2)}
            </h3>
            <p className="text-xs text-slate-500 font-medium mt-1">
              Per checkout transaction
            </p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <ShoppingBag size={24} />
          </div>
        </div>

        {/* Top Product */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div className="min-w-0 flex-1 pr-2">
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Top Product</p>
            <h3 className="text-lg font-bold text-slate-900 mt-1 truncate" title={topMedicine?.name || 'None'}>
              {topMedicine ? topMedicine.name : '—'}
            </h3>
            <p className="text-xs text-emerald-600 font-medium mt-1 truncate">
              {topMedicine ? `${currencySymbol}${topMedicine.revenue.toFixed(2)} (${topMedicine.quantity} sold)` : 'No sales yet'}
            </p>
          </div>
          <div className="w-12 h-12 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
            <Award size={24} />
          </div>
        </div>
      </div>

      {/* Main Charts Section */}
      {bills.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-12 text-center shadow-xs">
          <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <BarChart3 size={32} />
          </div>
          <h3 className="text-xl font-bold text-slate-800">No Bill History Found</h3>
          <p className="text-slate-500 max-w-md mx-auto text-sm mt-1">
            Complete and print bills in the Billing tab to generate sales reports, or click below to populate realistic sample data immediately.
          </p>
          <div className="mt-6">
            <button
              onClick={onAddSampleBills}
              className="px-6 py-3 bg-emerald-600 text-white rounded-xl font-bold hover:bg-emerald-700 transition-all shadow-md shadow-emerald-200 inline-flex items-center gap-2"
            >
              <Sparkles size={18} />
              Generate Sample Bill History
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Daily Revenue Area Chart */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col">
            <div className="flex justify-between items-start mb-4">
              <div>
                <h3 className="font-bold text-slate-900 text-lg flex items-center gap-2">
                  <TrendingUp size={18} className="text-emerald-600" />
                  Daily Revenue
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Revenue trend across {timeRange === 'all' ? 'all recorded dates' : `past ${timeRange.replace('days', ' days')}`}
                </p>
              </div>
              <div className="text-right">
                <span className="text-xs font-mono text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-lg font-bold">
                  {currencySymbol}{totalRevenue.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="w-full h-72 min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={dailyRevenueData}
                  margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="revenueGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#059669" stopOpacity={0.4} />
                      <stop offset="95%" stopColor="#059669" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                  <XAxis 
                    dataKey="dateStr" 
                    tick={{ fontSize: 11, fill: '#64748b' }} 
                    axisLine={{ stroke: '#e2e8f0' }}
                    tickLine={false}
                  />
                  <YAxis 
                    tick={{ fontSize: 11, fill: '#64748b' }} 
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => `${currencySymbol}${v}`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#1e293b',
                      borderRadius: '12px',
                      border: 'none',
                      color: '#ffffff',
                      boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
                      fontSize: '12px',
                      padding: '8px 12px'
                    }}
                    labelStyle={{ fontWeight: 'bold', color: '#94a3b8', marginBottom: '4px' }}
                    formatter={(val: any) => [`${currencySymbol}${Number(val).toFixed(2)}`, 'Revenue']}
                  />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    stroke="#059669"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#revenueGrad)"
                    dot={{ r: 3, fill: '#059669', strokeWidth: 1.5, stroke: '#ffffff' }}
                    activeDot={{ r: 6, fill: '#047857', stroke: '#ffffff', strokeWidth: 2 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Top Selling Medicines Bar Chart */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200/90 shadow-xs flex flex-col">
            <div className="flex justify-between items-start mb-4">
              <div>
                <h3 className="font-bold text-slate-900 text-lg flex items-center gap-2">
                  <BarChart3 size={18} className="text-teal-600" />
                  Top Selling Medicines
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Best performing items by {topMetric === 'revenue' ? 'total sales amount' : 'units sold'}
                </p>
              </div>

              {/* Metric Toggle */}
              <div className="flex bg-slate-100 p-1 rounded-xl text-xs font-semibold text-slate-600">
                <button
                  onClick={() => setTopMetric('revenue')}
                  className={`px-2.5 py-1 rounded-lg transition-all ${topMetric === 'revenue' ? 'bg-white text-emerald-700 shadow-xs' : 'hover:text-slate-900'}`}
                >
                  By Revenue
                </button>
                <button
                  onClick={() => setTopMetric('quantity')}
                  className={`px-2.5 py-1 rounded-lg transition-all ${topMetric === 'quantity' ? 'bg-white text-emerald-700 shadow-xs' : 'hover:text-slate-900'}`}
                >
                  By Quantity
                </button>
              </div>
            </div>

            <div className="w-full h-72 min-w-0">
              {topMedicinesChartData.length === 0 ? (
                <div className="h-full flex items-center justify-center text-slate-400 text-sm">
                  No medicine items recorded in this timeframe
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={topMedicinesChartData}
                    layout="vertical"
                    margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                    <XAxis 
                      type="number"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      axisLine={{ stroke: '#e2e8f0' }}
                      tickLine={false}
                      tickFormatter={(v) => topMetric === 'revenue' ? `${currencySymbol}${v}` : `${v}`}
                    />
                    <YAxis 
                      type="category"
                      dataKey="name" 
                      width={110}
                      tick={{ fontSize: 11, fill: '#334155' }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => v.length > 14 ? `${v.slice(0, 13)}…` : v}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#1e293b',
                        borderRadius: '12px',
                        border: 'none',
                        color: '#ffffff',
                        fontSize: '12px',
                        padding: '8px 12px'
                      }}
                      formatter={(val: any) => [
                        topMetric === 'revenue' 
                          ? `${currencySymbol}${Number(val).toFixed(2)}` 
                          : `${val} units`,
                        topMetric === 'revenue' ? 'Sales Revenue' : 'Units Sold'
                      ]}
                    />
                    <Bar 
                      dataKey={topMetric} 
                      radius={[0, 8, 8, 0]}
                    >
                      {topMedicinesChartData.map((_, index) => (
                        <Cell key={`cell-${index}`} fill={BAR_COLORS[index % BAR_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Detailed Medicine Sales Table */}
      {medicineSalesData.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
            <div>
              <h3 className="font-bold text-slate-800 text-base">Medicine Performance Breakdown</h3>
              <p className="text-xs text-slate-400 mt-0.5">Ranked overview of product sales volume and sales values</p>
            </div>
            <span className="bg-slate-200 text-slate-700 px-3 py-1 rounded-full text-xs font-bold">
              {medicineSalesData.length} MEDICINES
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 text-slate-400 text-xs font-bold uppercase tracking-wider">
                <tr>
                  <th className="px-6 py-3.5 w-16">Rank</th>
                  <th className="px-6 py-3.5">Medicine</th>
                  <th className="px-6 py-3.5 text-center">Units Sold</th>
                  <th className="px-6 py-3.5 text-center">Times Billed</th>
                  <th className="px-6 py-3.5 text-right">Total Revenue</th>
                  <th className="px-6 py-3.5 text-right">% of Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {medicineSalesData.slice(0, 10).map((med, index) => {
                  const share = totalRevenue > 0 ? (med.revenue / totalRevenue) * 100 : 0;
                  return (
                    <tr key={med.name} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-6 py-4 font-mono font-bold text-slate-400">
                        {index === 0 ? (
                          <span className="w-6 h-6 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center text-xs font-bold">1</span>
                        ) : index === 1 ? (
                          <span className="w-6 h-6 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center text-xs font-bold">2</span>
                        ) : index === 2 ? (
                          <span className="w-6 h-6 rounded-full bg-amber-50 text-amber-600 border border-amber-200 flex items-center justify-center text-xs font-bold">3</span>
                        ) : (
                          `#${index + 1}`
                        )}
                      </td>
                      <td className="px-6 py-4 font-semibold text-slate-800">
                        {med.name}
                      </td>
                      <td className="px-6 py-4 text-center font-mono text-slate-600">
                        {med.quantity}
                      </td>
                      <td className="px-6 py-4 text-center text-slate-500">
                        {med.ordersCount}
                      </td>
                      <td className="px-6 py-4 text-right font-mono font-bold text-slate-800">
                        {currencySymbol}{med.revenue.toFixed(2)}
                      </td>
                      <td className="px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <div className="w-16 bg-slate-100 h-2 rounded-full overflow-hidden">
                            <div 
                              className="bg-emerald-500 h-full rounded-full" 
                              style={{ width: `${Math.min(100, Math.max(2, share))}%` }}
                            />
                          </div>
                          <span className="font-mono text-xs text-slate-500 w-10 text-right">
                            {share.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Recent Bills Log */}
      {filteredBills.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
          <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
            <div>
              <h3 className="font-bold text-slate-800 text-base">Recent Invoices in Timeframe</h3>
              <p className="text-xs text-slate-400 mt-0.5">Latest customer invoices contributing to these reports</p>
            </div>
            <span className="text-xs text-slate-500 font-medium">
              Showing up to 6 recent invoices
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 text-slate-400 text-xs font-bold uppercase tracking-wider">
                <tr>
                  <th className="px-6 py-3.5">Invoice #</th>
                  <th className="px-6 py-3.5">Date & Time</th>
                  <th className="px-6 py-3.5">Customer</th>
                  <th className="px-6 py-3.5 text-center">Items</th>
                  <th className="px-6 py-3.5 text-right">Subtotal</th>
                  <th className="px-6 py-3.5 text-right">Final Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredBills.slice(0, 6).map((bill) => (
                  <tr key={bill.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-6 py-4 font-mono font-bold text-slate-700">
                      #{bill.id.slice(0, 8).toUpperCase()}
                    </td>
                    <td className="px-6 py-4 text-slate-500 text-xs">
                      {new Date(bill.date).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                    </td>
                    <td className="px-6 py-4 font-medium text-slate-800">
                      {bill.customerName || <span className="text-slate-400 italic">Cash Customer</span>}
                    </td>
                    <td className="px-6 py-4 text-center">
                      <span className="bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full text-xs font-semibold">
                        {bill.items.length} {bill.items.length === 1 ? 'item' : 'items'}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right font-mono text-slate-500">
                      {currencySymbol}{bill.subtotal.toFixed(2)}
                    </td>
                    <td className="px-6 py-4 text-right font-mono font-bold text-emerald-700">
                      {currencySymbol}{bill.totalAmount.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
