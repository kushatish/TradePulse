import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import { inr } from '../services/api';
export default function StockChart({ chartData }) {
  return (
    <div className="h-[320px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={chartData} margin={{ top: 10, right: 5, left: 5, bottom: 0 }}>
          <defs>
            <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#245ddd" stopOpacity={0.22} />
              <stop offset="100%" stopColor="#245ddd" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#edf1f7" vertical={false} />
          <XAxis
            dataKey="timestamp"
            tickFormatter={(v) =>
              new Date(v).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            }
            tick={{ fill: '#8593a7', fontSize: 10 }}
            minTickGap={60}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            domain={['auto', 'auto']}
            tick={{ fill: '#8593a7', fontSize: 10 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(v) => Number(v).toLocaleString('en-IN')}
            width={55}
          />
          <Tooltip
            formatter={(v) => [inr(v), 'Price']}
            labelFormatter={(v) => new Date(v).toLocaleString()}
            contentStyle={{ borderRadius: 12, borderColor: '#e5eaf2', fontSize: 12 }}
          />
          <Area
            type="monotone"
            dataKey="price"
            stroke="#245ddd"
            strokeWidth={2.5}
            fill="url(#priceFill)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
