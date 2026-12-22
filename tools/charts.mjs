import * as echarts from 'echarts/core';
import { BarChart, LineChart, PieChart, ScatterChart, HeatmapChart, BoxplotChart, TreemapChart, RadarChart, SankeyChart } from 'echarts/charts';
import { GridComponent, TooltipComponent, LegendComponent, VisualMapComponent, MarkLineComponent, RadarComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { UniversalTransition, LabelLayout } from 'echarts/features';

echarts.use([BarChart, LineChart, PieChart, ScatterChart, HeatmapChart, BoxplotChart, TreemapChart, RadarChart, SankeyChart,
  GridComponent, TooltipComponent, LegendComponent, VisualMapComponent, MarkLineComponent, RadarComponent, CanvasRenderer, UniversalTransition, LabelLayout]);
export const init = echarts.init;
