import React, { useState, useEffect, useMemo, useRef } from 'react';
import { initializeApp } from 'firebase/app';
import { 
  getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut 
} from 'firebase/auth';
import { 
  getFirestore, collection, addDoc, onSnapshot, query, orderBy, deleteDoc, doc, setDoc
} from 'firebase/firestore';
import { 
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer 
} from 'recharts';
import { 
  Wallet, TrendingUp, TrendingDown, Clock, Plus, LogOut, Trash2, 
  RefreshCw, Settings, DollarSign, Calendar
} from 'lucide-react';

const firebaseConfig = {
  apiKey: "AIzaSyBP5InCZFA0HpbZ6unnB3DyfkH86cu6_oA",
  authDomain: "stock-tracker-app-adbc2.firebaseapp.com",
  projectId: "stock-tracker-app-adbc2",
  storageBucket: "stock-tracker-app-adbc2.firebasestorage.app",
  messagingSenderId: "657184099055",
  appId: "1:657184099055:web:1038eaca1ed4ef553ae91a"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const appId = 'stock-tracker-v1';

export default function App() {
  const [user, setUser] = useState(null);
  const [activeTab, setActiveTab] = useState('OVERVIEW');
  const [transactions, setTransactions] = useState([]);
  const [customPrices, setCustomPrices] = useState({});
  const [fugleToken, setFugleToken] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState(null);
  const [settingsStatus, setSettingsStatus] = useState({ type: '', message: '' });

  // 費率設定
  const [userSettings, setUserSettings] = useState({
    feeDiscount: 0.6,
    minFee: 20,
    taxRate: 0.003
  });

  // 表單狀態
  const [formData, setFormData] = useState({
    type: 'BUY',
    symbol: '',
    date: new Date().toISOString().split('T')[0],
    price: '',
    shares: '',
    fee: '',
    tax: ''
  });
  const [formStatus, setFormStatus] = useState({ type: '', message: '' });

  // 圖表日期篩選
  const [chartDateRange, setChartDateRange] = useState('ALL');
  const [customDateRange, setCustomDateRange] = useState({
    start: new Date(new Date().setMonth(new Date().getMonth() - 1)).toISOString().split('T')[0],
    end: new Date().toISOString().split('T')[0]
  });

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (!user) return;

    const q = query(
      collection(db, 'artifacts', appId, 'users', user.uid, 'transactions'),
      orderBy('timestamp', 'desc')
    );
    const unsubscribeTx = onSnapshot(q, (snapshot) => {
      const txData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      setTransactions(txData);
    });

    const settingsRef = doc(db, 'artifacts', appId, 'users', user.uid, 'settings', 'config');
    const unsubscribeSettings = onSnapshot(settingsRef, (snapshot) => {
      if (snapshot.exists()) {
        const data = snapshot.data();
        if (data.fugleToken) setFugleToken(data.fugleToken);
        if (data.settings) setUserSettings(prev => ({ ...prev, ...data.settings }));
      }
    });

    return () => {
      unsubscribeTx();
      unsubscribeSettings();
    };
  }, [user]);

  useEffect(() => {
    if (formData.price && formData.shares) {
      const value = parseFloat(formData.price) * parseFloat(formData.shares);
      if (!isNaN(value) && value > 0) {
        let calculatedFee = value * 0.001425 * userSettings.feeDiscount;
        calculatedFee = Math.max(userSettings.minFee, Math.floor(calculatedFee));
        let calculatedTax = formData.type === 'SELL' ? Math.floor(value * userSettings.taxRate) : 0;
        
        setFormData(prev => ({
          ...prev,
          fee: calculatedFee.toString(),
          tax: calculatedTax.toString()
        }));
      }
    }
  }, [formData.price, formData.shares, formData.type, userSettings]);

  useEffect(() => {
    if (fugleToken && transactions.length > 0) {
      syncFuglePrices();
      const interval = setInterval(() => {
        syncFuglePrices();
      }, 10 * 60 * 1000); // 10 minutes
      return () => clearInterval(interval);
    }
  }, [fugleToken, transactions]);

  const handleLogin = async () => {
    const provider = new GoogleAuthProvider();
    try { await signInWithPopup(auth, provider); } 
    catch (error) { console.error("Login failed", error); }
  };

  const handleLogout = () => signOut(auth);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormStatus({ type: '', message: '' });
    if (!formData.symbol || !formData.price || !formData.shares) {
      setFormStatus({ type: 'error', message: '請填寫完整資訊！' });
      return;
    }

    try {
      const txRef = collection(db, 'artifacts', appId, 'users', user.uid, 'transactions');
      await addDoc(txRef, {
        type: formData.type,
        symbol: formData.symbol.toUpperCase(),
        date: formData.date,
        price: parseFloat(formData.price),
        shares: parseFloat(formData.shares),
        fee: parseFloat(formData.fee) || 0,
        tax: parseFloat(formData.tax) || 0,
        timestamp: new Date(formData.date).getTime()
      });
      
      setFormStatus({ type: 'success', message: '交易紀錄已新增！' });
      setFormData(prev => ({ ...prev, symbol: '', price: '', shares: '', fee: '', tax: '' }));
      setTimeout(() => setFormStatus({ type: '', message: '' }), 3000);
    } catch (error) {
      setFormStatus({ type: 'error', message: '儲存失敗，請重試。' });
    }
  };

  const handleDelete = async (id) => {
    if (window.confirm('確定要刪除這筆紀錄嗎？此動作無法復原。')) {
      try {
        await deleteDoc(doc(db, 'artifacts', appId, 'users', user.uid, 'transactions', id));
      } catch (error) { console.error("Delete failed", error); }
    }
  };

  const saveSettings = async () => {
    if (!user) return;
    setSettingsStatus({ type: '', message: '' });
    try {
      const settingsRef = doc(db, 'artifacts', appId, 'users', user.uid, 'settings', 'config');
      await setDoc(settingsRef, { fugleToken, settings: userSettings }, { merge: true });
      setSettingsStatus({ type: 'success', message: '設定已成功儲存！' });
      setTimeout(() => setSettingsStatus({ type: '', message: '' }), 3000);
    } catch (error) {
      setSettingsStatus({ type: 'error', message: '設定儲存失敗。' });
    }
  };

  const handleCustomPriceChange = (symbol, priceStr) => {
    const price = parseFloat(priceStr);
    if (!isNaN(price)) {
      setCustomPrices(prev => ({ ...prev, [symbol]: price }));
    }
  };

  const syncFuglePrices = async () => {
    if (!fugleToken) {
      alert("請先至「系統設定」填寫 Fugle API Token");
      return;
    }
    
    setIsSyncing(true);
    try {
      const symbols = [...new Set(transactions.map(tx => tx.symbol))];
      const newPrices = { ...customPrices };
      
      for (const symbol of symbols) {
        try {
          const res = await fetch(`https://api.fugle.tw/marketdata/v1.0/stock/intraday/quote/${symbol}`, {
            headers: { 'X-API-KEY': fugleToken }
          });
          const data = await res.json();
          if (data?.lastPrice) {
            newPrices[symbol] = data.lastPrice;
          }
        } catch (err) { console.warn(`Failed to fetch ${symbol}`); }
      }
      
      setCustomPrices(newPrices);
      setLastSyncTime(new Date());
    } catch (error) {
      console.error("Sync failed", error);
    } finally {
      setIsSyncing(false);
    }
  };

  const { summary, inventory, chartData, enrichedTxs } = useMemo(() => {
    const sortedTxs = [...transactions].sort((a, b) => a.timestamp - b.timestamp);
    
    let currentInventory = {}; 
    let cumulativeRealizedProfit = 0;
    let totalUnrealizedProfit = 0;
    let totalMarketValue = 0;
    
    const historyChart = [];
    let rollingInvested = 0;
    let enrichedTxsArray = [];

    sortedTxs.forEach(tx => {
      if (!currentInventory[tx.symbol]) {
        currentInventory[tx.symbol] = { shares: 0, totalCost: 0, lastPrice: 0 };
      }
      
      const inv = currentInventory[tx.symbol];
      inv.lastPrice = tx.price;
      
      let profitThisTx = 0;
      const txFee = tx.fee || 0;
      const txTax = tx.tax || 0;
      const tradeValue = tx.price * tx.shares;

      if (tx.type === 'BUY') {
        inv.shares += tx.shares;
        inv.totalCost += (tradeValue + txFee); // 買入總成本含手續費
        rollingInvested += (tradeValue + txFee);
      } else if (tx.type === 'SELL') {
        const avgCost = inv.shares > 0 ? inv.totalCost / inv.shares : tx.price;
        const costOfSold = avgCost * tx.shares;
        
        const netReceive = tradeValue - txFee - txTax; // 賣出淨得扣除手續費與稅
        profitThisTx = netReceive - costOfSold; 
        
        cumulativeRealizedProfit += profitThisTx;
        inv.shares = Math.max(0, inv.shares - tx.shares);
        inv.totalCost = inv.shares > 0 ? inv.totalCost - costOfSold : 0; 
        rollingInvested = Math.max(0, rollingInvested - costOfSold);
      }

      enrichedTxsArray.push({ ...tx, profitThisTx });

      // 新增：計算該筆交易當下的歷史總市值 (利用當時的庫存股數與最後已知價格)
      let historicalMarketValue = 0;
      Object.values(currentInventory).forEach(item => {
        if (item.shares > 0) {
          historicalMarketValue += item.shares * item.lastPrice;
        }
      });

      historyChart.push({
        date: tx.date,
        '投入本金': Math.round(rollingInvested),
        '累計已實現損益': Math.round(cumulativeRealizedProfit),
        '總市值': Math.round(historicalMarketValue)
      });
    });

    Object.entries(currentInventory).forEach(([symbol, item]) => {
      if (item.shares > 0) {
        const currentPrice = customPrices[symbol] !== undefined ? customPrices[symbol] : item.lastPrice;
        const marketValue = currentPrice * item.shares;
        
        // 預估賣出成本（手續費 + 稅）
        const estFee = Math.max(userSettings.minFee, Math.floor(marketValue * 0.001425 * userSettings.feeDiscount));
        const estTax = Math.floor(marketValue * userSettings.taxRate);
        const netMarketValue = marketValue - estFee - estTax;

        const unrealized = netMarketValue - item.totalCost;
        
        item.currentPrice = currentPrice;
        item.marketValue = marketValue;
        item.unrealizedProfit = unrealized;
        item.roi = item.totalCost > 0 ? (unrealized / item.totalCost) * 100 : 0;
        
        totalUnrealizedProfit += unrealized;
        totalMarketValue += marketValue;
      }
    });

    const currentTotalInvested = Object.values(currentInventory).reduce((sum, item) => sum + item.totalCost, 0);

    return {
      summary: {
        totalInvested: currentTotalInvested,
        realizedProfit: cumulativeRealizedProfit,
        unrealizedProfit: totalUnrealizedProfit,
        totalMarketValue: totalMarketValue
      },
      inventory: currentInventory,
      chartData: historyChart,
      enrichedTxs: enrichedTxsArray
    };
  }, [transactions, customPrices, userSettings]);

  const filteredChartData = useMemo(() => {
    if (chartDateRange === 'ALL') return chartData;
    
    let startDate;
    const now = new Date();
    
    if (chartDateRange === '1M') {
      startDate = new Date(now.setDate(now.getDate() - 30));
    } else if (chartDateRange === '3M') {
      startDate = new Date(now.setDate(now.getDate() - 90));
    } else if (chartDateRange === '1Y') {
      startDate = new Date(now.setDate(now.getDate() - 360));
    } else if (chartDateRange === 'CUSTOM' && customDateRange.start) {
      startDate = new Date(customDateRange.start);
    }

    return chartData.filter(dataPoint => {
      const pointDate = new Date(dataPoint.date);
      return pointDate >= startDate && (!customDateRange.end || pointDate <= new Date(customDateRange.end));
    });
  }, [chartData, chartDateRange, customDateRange]);

  const periodRealizedProfit = useMemo(() => {
    if (chartDateRange === 'ALL') return summary.realizedProfit;

    let startDate, endDate;
    const now = new Date();

    if (chartDateRange === '1M') {
      startDate = new Date(now.setDate(now.getDate() - 30));
      endDate = new Date();
    } else if (chartDateRange === '3M') {
      startDate = new Date(now.setDate(now.getDate() - 90));
      endDate = new Date();
    } else if (chartDateRange === '1Y') {
      startDate = new Date(now.setDate(now.getDate() - 360));
      endDate = new Date();
    }else if (chartDateRange === 'CUSTOM' && customDateRange.start && customDateRange.end) {
      startDate = new Date(customDateRange.start);
      endDate = new Date(customDateRange.end);
      endDate.setHours(23, 59, 59, 999);
    } else {
      return summary.realizedProfit; 
    }

    return enrichedTxs.reduce((sum, tx) => {
      const txDate = new Date(tx.date);
      if (txDate >= startDate && txDate <= endDate) {
         return sum + (tx.profitThisTx || 0);
      }
      return sum;
    }, 0);
  }, [enrichedTxs, chartDateRange, customDateRange, summary.realizedProfit]);

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-3xl shadow-sm max-w-md w-full border border-slate-100">
          <div className="w-16 h-16 bg-indigo-100 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <Wallet className="w-8 h-8 text-indigo-600" />
          </div>
          <h1 className="text-2xl font-bold text-center text-slate-800 mb-2">專屬股票記帳</h1>
          <p className="text-center text-slate-500 mb-8">安全記錄你的每一筆投資，掌握真實獲利</p>
          <button
            onClick={handleLogin}
            className="w-full bg-slate-900 text-white font-medium py-3.5 px-4 rounded-xl hover:bg-slate-800 transition-colors flex items-center justify-center gap-2"
          >
            使用 Google 帳號登入
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Sidebar */}
      <aside className="w-full md:w-64 bg-white border-r border-slate-200 flex flex-col">
        <div className="p-6 flex items-center gap-3">
          <div className="bg-indigo-600 p-2 rounded-xl">
            <Wallet className="w-5 h-5 text-white" />
          </div>
          <span className="font-bold text-xl text-slate-800">StockTracker</span>
        </div>
        <nav className="flex-1 px-4 space-y-1">
          {[
            { id: 'OVERVIEW', icon: TrendingUp, label: '資產總覽' },
            { id: 'ADD', icon: Plus, label: '新增紀錄' },
            { id: 'HISTORY', icon: Clock, label: '歷史紀錄' },
            { id: 'SETTINGS', icon: Settings, label: '系統設定' },
          ].map(item => (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-colors ${
                activeTab === item.id 
                  ? 'bg-indigo-50 text-indigo-700' 
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <item.icon className="w-5 h-5" />
              {item.label}
            </button>
          ))}
        </nav>
        <div className="p-4 border-t border-slate-100">
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-4 py-2 text-slate-500 hover:text-rose-600 transition-colors font-medium text-sm"
          >
            <LogOut className="w-4 h-4" />
            登出帳號
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 p-4 md:p-8 overflow-y-auto">
        <div className="max-w-5xl mx-auto space-y-8">
          
          {/* Header */}
          <header className="flex justify-between items-center">
            <div>
              <h2 className="text-2xl font-bold text-slate-800">
                {activeTab === 'OVERVIEW' && '資產總覽'}
                {activeTab === 'ADD' && '新增交易紀錄'}
                {activeTab === 'HISTORY' && '歷史交易明細'}
                {activeTab === 'SETTINGS' && '系統與成本設定'}
              </h2>
              <p className="text-slate-500 text-sm mt-1">哈囉，{user.displayName}</p>
            </div>
          </header>

          {/* Tab: OVERVIEW */}
          {activeTab === 'OVERVIEW' && (
            <div className="space-y-6">
              {/* Stats Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
                  <div className="text-slate-500 text-sm font-medium mb-1 flex items-center gap-2">
                    <Wallet className="w-4 h-4" /> 持倉總成本
                  </div>
                  <div className="text-2xl font-bold text-slate-800">${Math.round(summary.totalInvested).toLocaleString()}</div>
                </div>
                
                <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
                  <div className="text-slate-500 text-sm font-medium mb-1 flex items-center gap-2">
                    <DollarSign className="w-4 h-4" /> 目前總市值
                  </div>
                  <div className="text-2xl font-bold text-slate-800">${Math.round(summary.totalMarketValue).toLocaleString()}</div>
                </div>

                <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
                  <div className="text-slate-500 text-sm font-medium mb-1 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4" /> 總未實現損益
                  </div>
                  <div className={`text-2xl font-bold ${summary.unrealizedProfit >= 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                    {summary.unrealizedProfit > 0 ? '+' : ''}{Math.round(summary.unrealizedProfit).toLocaleString()}
                  </div>
                </div>

                <div className="bg-indigo-600 p-6 rounded-2xl shadow-sm text-white">
                  <div className="text-indigo-100 text-sm font-medium mb-1 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4" /> 
                    {chartDateRange === 'ALL' ? '累計已實現損益' : '區間已實現損益'}
                  </div>
                  <div className="text-2xl font-bold">
                    {periodRealizedProfit > 0 ? '+' : ''}{Math.round(periodRealizedProfit).toLocaleString()}
                  </div>
                </div>
              </div>

              {/* Chart Section */}
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
                  <h3 className="text-lg font-bold text-slate-800">資產歷史變化</h3>
                  
                  {/* Date Range Selectors */}
                  <div className="flex flex-wrap items-center gap-2">
                    {['ALL', '1M', '3M', '1Y', 'CUSTOM'].map(range => (
                      <button
                        key={range}
                        onClick={() => setChartDateRange(range)}
                        className={`px-3 py-1.5 text-sm font-medium rounded-lg transition-colors ${
                          chartDateRange === range 
                            ? 'bg-slate-800 text-white' 
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {range === 'ALL' && '全部'}
                        {range === '1M' && '一個月'}
                        {range === '3M' && '三個月'}
                        {range === '1Y' && '一年'}
                        {range === 'CUSTOM' && '自訂'}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Custom Date Inputs */}
                {chartDateRange === 'CUSTOM' && (
                  <div className="flex items-center gap-4 mb-6 bg-slate-50 p-4 rounded-xl border border-slate-100">
                    <div className="flex-1">
                      <label className="text-xs text-slate-500 font-medium block mb-1">開始日期</label>
                      <input 
                        type="date" 
                        value={customDateRange.start}
                        onChange={(e) => setCustomDateRange(prev => ({ ...prev, start: e.target.value }))}
                        className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div className="text-slate-400 mt-5">至</div>
                    <div className="flex-1">
                      <label className="text-xs text-slate-500 font-medium block mb-1">結束日期</label>
                      <input 
                        type="date" 
                        value={customDateRange.end}
                        onChange={(e) => setCustomDateRange(prev => ({ ...prev, end: e.target.value }))}
                        className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>
                )}

                <div className="h-72 w-full">
                  {filteredChartData.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={filteredChartData}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis 
                          dataKey="date" 
                          axisLine={false} 
                          tickLine={false} 
                          tick={{ fill: '#64748b', fontSize: 12 }}
                          dy={10}
                        />
                        <YAxis 
                          axisLine={false} 
                          tickLine={false} 
                          tick={{ fill: '#64748b', fontSize: 12 }}
                          dx={-10}
                          tickFormatter={(value) => `$${value.toLocaleString()}`}
                        />
                        <Tooltip 
                          contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                          formatter={(value) => `$${value.toLocaleString()}`}
                        />
                        <Line type="monotone" dataKey="投入本金" stroke="#94a3b8" strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="累計已實現損益" stroke="#4f46e5" strokeWidth={3} dot={{ r: 4, strokeWidth: 2 }} activeDot={{ r: 6 }} />
                        <Line type="monotone" dataKey="總市值" stroke="#10b981" strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-slate-400">尚無足夠數據繪製圖表</div>
                  )}
                </div>
              </div>

              {/* Inventory Table */}
              <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
                <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                  <h3 className="text-lg font-bold text-slate-800">目前庫存</h3>
                  <div className="flex items-center gap-3">
                    {lastSyncTime && (
                      <span className="text-xs text-slate-400">
                        最後同步: {lastSyncTime.toLocaleTimeString()}
                      </span>
                    )}
                    <button 
                      onClick={syncFuglePrices}
                      disabled={isSyncing}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 text-indigo-700 text-sm font-medium rounded-lg hover:bg-indigo-100 transition-colors disabled:opacity-50"
                    >
                      <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
                      {isSyncing ? '同步中...' : '即時同步'}
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-50/50 text-slate-500 text-sm">
                        <th className="p-4 font-medium">代號</th>
                        <th className="p-4 font-medium text-right">持有股數</th>
                        <th className="p-4 font-medium text-right">均價成本</th>
                        <th className="p-4 font-medium text-right bg-indigo-50/30">現價(可輸入)</th>
                        <th className="p-4 font-medium text-right">總市值</th>
                        <th className="p-4 font-medium text-right">未實現損益</th>
                        <th className="p-4 font-medium text-right">報酬率</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {Object.entries(inventory).filter(([_, item]) => item.shares > 0).length === 0 ? (
                        <tr><td colSpan="7" className="p-8 text-center text-slate-400">目前無庫存</td></tr>
                      ) : (
                        Object.entries(inventory).map(([symbol, item]) => {
                          if (item.shares === 0) return null;
                          const avgCost = item.totalCost / item.shares;
                          const isProfit = item.unrealizedProfit >= 0;
                          
                          return (
                            <tr key={symbol} className="hover:bg-slate-50/50 transition-colors">
                              <td className="p-4 font-bold text-slate-800">{symbol}</td>
                              <td className="p-4 text-right">{item.shares.toLocaleString()}</td>
                              <td className="p-4 text-right text-slate-600">${avgCost.toFixed(2)}</td>
                              <td className="p-4 text-right bg-indigo-50/10">
                                <input 
                                  type="number"
                                  value={item.currentPrice}
                                  onChange={(e) => handleCustomPriceChange(symbol, e.target.value)}
                                  className="w-24 text-right bg-white border border-slate-200 rounded px-2 py-1 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none"
                                />
                              </td>
                              <td className="p-4 text-right font-medium text-slate-700">${Math.round(item.marketValue).toLocaleString()}</td>
                              <td className={`p-4 text-right font-bold ${isProfit ? 'text-rose-600' : 'text-emerald-600'}`}>
                                {isProfit ? '+' : ''}{Math.round(item.unrealizedProfit).toLocaleString()}
                              </td>
                              <td className={`p-4 text-right font-medium ${isProfit ? 'text-rose-600' : 'text-emerald-600'}`}>
                                {isProfit ? '+' : ''}{item.roi.toFixed(2)}%
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Tab: ADD */}
          {activeTab === 'ADD' && (
            <div className="bg-white p-6 md:p-8 rounded-3xl shadow-sm border border-slate-100 max-w-2xl">
              <form onSubmit={handleSubmit} className="space-y-6">
                
                {/* Type Selection */}
                <div className="grid grid-cols-2 gap-4 bg-slate-50 p-1.5 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, type: 'BUY' })}
                    className={`py-3 font-bold rounded-lg transition-all ${
                      formData.type === 'BUY' 
                        ? 'bg-white text-indigo-700 shadow-sm' 
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    買入 (BUY)
                  </button>
                  <button
                    type="button"
                    onClick={() => setFormData({ ...formData, type: 'SELL' })}
                    className={`py-3 font-bold rounded-lg transition-all ${
                      formData.type === 'SELL' 
                        ? 'bg-white text-rose-600 shadow-sm' 
                        : 'text-slate-500 hover:text-slate-700'
                    }`}
                  >
                    賣出 (SELL)
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Symbol & Date */}
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-slate-700">股票代號</label>
                    <input
                      type="text"
                      name="symbol"
                      placeholder="e.g. 2330, AAPL"
                      value={formData.symbol}
                      onChange={handleInputChange}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none bg-slate-50 focus:bg-white transition-colors uppercase"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-slate-700">交易日期</label>
                    <input
                      type="date"
                      name="date"
                      value={formData.date}
                      onChange={handleInputChange}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none bg-slate-50 focus:bg-white transition-colors"
                    />
                  </div>

                  {/* Price & Shares */}
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-slate-700">成交單價</label>
                    <div className="relative">
                      <span className="absolute left-4 top-3.5 text-slate-400">$</span>
                      <input
                        type="number"
                        name="price"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={formData.price}
                        onChange={handleInputChange}
                        className="w-full pl-8 pr-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none bg-slate-50 focus:bg-white transition-colors"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-slate-700">成交股數</label>
                    <input
                      type="number"
                      name="shares"
                      min="1"
                      placeholder="例如: 1000"
                      value={formData.shares}
                      onChange={handleInputChange}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none bg-slate-50 focus:bg-white transition-colors"
                    />
                  </div>

                  {/* Fees & Taxes */}
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-slate-700 flex items-center justify-between">
                      <span>手續費</span>
                      <span className="text-[10px] text-slate-400 font-normal">系統自動計算</span>
                    </label>
                    <div className="relative">
                      <span className="absolute left-4 top-3.5 text-slate-400">$</span>
                      <input
                        type="number"
                        name="fee"
                        min="0"
                        value={formData.fee}
                        onChange={handleInputChange}
                        className="w-full pl-8 pr-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none bg-slate-50 focus:bg-white transition-colors"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-slate-700 flex items-center justify-between">
                      <span>交易稅</span>
                      <span className="text-[10px] text-slate-400 font-normal">僅賣出收取</span>
                    </label>
                    <div className="relative">
                      <span className="absolute left-4 top-3.5 text-slate-400">$</span>
                      <input
                        type="number"
                        name="tax"
                        min="0"
                        value={formData.tax}
                        onChange={handleInputChange}
                        className="w-full pl-8 pr-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none bg-slate-50 focus:bg-white transition-colors"
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-4">
                  <button
                    type="submit"
                    className="w-full bg-indigo-600 text-white font-bold py-4 px-4 rounded-xl hover:bg-indigo-700 focus:ring-4 focus:ring-indigo-100 transition-all shadow-sm"
                  >
                    儲存紀錄
                  </button>
                  {formStatus.message && (
                    <div className={`mt-4 p-3 text-sm rounded-lg text-center ${
                      formStatus.type === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                    }`}>
                      {formStatus.message}
                    </div>
                  )}
                </div>
              </form>
            </div>
          )}

          {/* Tab: HISTORY */}
          {activeTab === 'HISTORY' && (
            <div className="bg-white rounded-2xl shadow-sm border border-slate-100 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-500 text-sm border-b border-slate-100">
                      <th className="p-4 font-medium">日期</th>
                      <th className="p-4 font-medium">類型</th>
                      <th className="p-4 font-medium">代號</th>
                      <th className="p-4 font-medium text-right">股數</th>
                      <th className="p-4 font-medium text-right">單價</th>
                      <th className="p-4 font-medium text-right">淨收付/總額</th>
                      <th className="p-4 font-medium text-center">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {transactions.length === 0 ? (
                      <tr>
                        <td colSpan="7" className="p-12 text-center text-slate-400">尚無任何交易紀錄</td>
                      </tr>
                    ) : (
                      transactions.map((tx) => {
                        const tradeValue = tx.shares * tx.price;
                        const netAmount = tx.type === 'BUY' 
                          ? tradeValue + (tx.fee || 0) 
                          : tradeValue - (tx.fee || 0) - (tx.tax || 0);
                        
                        return (
                          <tr key={tx.id} className="hover:bg-slate-50 transition-colors group">
                            <td className="p-4 text-slate-600 text-sm">{tx.date}</td>
                            <td className="p-4">
                              <span className={`inline-flex px-2 py-1 text-xs font-bold rounded-md ${tx.type === 'BUY' ? 'bg-indigo-50 text-indigo-700' : 'bg-rose-50 text-rose-700'}`}>
                                {tx.type === 'BUY' ? '買入' : '賣出'}
                              </span>
                            </td>
                            <td className="p-4 font-bold text-slate-800">{tx.symbol}</td>
                            <td className="p-4 text-right text-slate-600">{tx.shares.toLocaleString()}</td>
                            <td className="p-4 text-right text-slate-600">${tx.price.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 4})}</td>
                            <td className="p-4 text-right font-medium text-slate-800">
                              ${Math.round(netAmount).toLocaleString()}
                              {(tx.fee > 0 || tx.tax > 0) && (
                                <div className="text-[10px] text-slate-400 font-normal mt-0.5">
                                  費 {tx.fee || 0} / 稅 {tx.tax || 0}
                                </div>
                              )}
                            </td>
                            <td className="p-4 text-center">
                              <button 
                                onClick={() => handleDelete(tx.id)}
                                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors opacity-0 group-hover:opacity-100"
                                title="刪除紀錄"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Tab: SETTINGS */}
          {activeTab === 'SETTINGS' && (
            <div className="bg-white p-6 md:p-8 rounded-3xl shadow-sm border border-slate-100 max-w-2xl space-y-8">
              
              <div className="space-y-4">
                <h3 className="text-lg font-bold text-slate-700 flex items-center gap-2">
                  <TrendingUp className="w-5 h-5 text-indigo-600" />
                  Fugle 富果 API 自動查價
                </h3>
                <p className="text-sm text-slate-500 leading-relaxed">
                  申請富果 API Token，即可在首頁開啟「一鍵同步現價」功能，幫助你自動試算最新未實現損益。
                  請前往 <a href="https://developer.fugle.tw/" target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">Fugle Developer</a> 申請 API 憑證。
                </p>
                <input
                  type="password"
                  placeholder="請貼上你的 X-API-KEY..."
                  value={fugleToken}
                  onChange={(e) => setFugleToken(e.target.value)}
                  className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none font-mono text-sm tracking-widest"
                />
              </div>

              <hr className="border-slate-100" />

              <div className="space-y-4">
                <h3 className="text-lg font-bold text-slate-700 flex items-center gap-2">
                  <DollarSign className="w-5 h-5 text-indigo-600" />
                  交易成本與費率設定
                </h3>
                <p className="text-sm text-slate-500">此設定將用於自動計算新增交易時的手續費，以及預估「未實現損益」時所需的扣除成本。</p>
                
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-slate-700 block">券商手續費折讓</label>
                    <select
                      value={userSettings.feeDiscount}
                      onChange={(e) => setUserSettings(prev => ({ ...prev, feeDiscount: parseFloat(e.target.value) }))}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none bg-white font-medium text-slate-700"
                    >
                      <option value="1">無折扣 (100%)</option>
                      <option value="0.6">6 折 (60%)</option>
                      <option value="0.5">5 折 (50%)</option>
                      <option value="0.3">3 折 (30%)</option>
                      <option value="0.28">2.8 折 (28%)</option>
                      <option value="0.1">1 折 (10%)</option>
                      <option value="0">免手續費 (0%)</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-slate-700 block">低收門檻 (元)</label>
                    <input
                      type="number"
                      value={userSettings.minFee}
                      onChange={(e) => setUserSettings(prev => ({ ...prev, minFee: parseFloat(e.target.value) || 0 }))}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none font-medium text-slate-700"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-sm font-medium text-slate-700 block">預設交易稅率</label>
                    <select
                      value={userSettings.taxRate}
                      onChange={(e) => setUserSettings(prev => ({ ...prev, taxRate: parseFloat(e.target.value) }))}
                      className="w-full px-4 py-3 rounded-xl border border-slate-200 focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none bg-white font-medium text-slate-700"
                    >
                      <option value="0.003">千分之三 (一般股票)</option>
                      <option value="0.0015">千分之 1.5 (當沖)</option>
                      <option value="0.001">千分之一 (ETF)</option>
                      <option value="0">免稅</option>
                    </select>
                  </div>
                </div>
              </div>

              <div className="pt-4">
                <button
                  onClick={saveSettings}
                  className="w-full bg-slate-900 text-white font-bold py-3.5 px-4 rounded-xl hover:bg-slate-800 transition-colors shadow-sm"
                >
                  儲存系統設定
                </button>
                {settingsStatus.message && (
                  <div className={`mt-4 p-3 text-sm rounded-lg text-center ${
                    settingsStatus.type === 'success' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                  }`}>
                    {settingsStatus.message}
                  </div>
                )}
              </div>
            </div>
          )}

        </div>
      </main>
    </div>
  );
}