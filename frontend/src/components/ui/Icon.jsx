/**
 * Curated icon registry (tree-shakeable). The dynamic <Icon name> is used where
 * an icon is referenced by string (navigation, status maps). Feature components
 * should import lucide icons directly for one-offs.
 */
import {
  LayoutDashboard, FolderKanban, Boxes, Cpu, ShieldCheck, FileText, FolderOpen,
  Settings, CheckCircle2, XCircle, AlertTriangle, CircleDashed, MinusCircle,
  Search, Plus, ChevronRight, ChevronDown, ChevronLeft, ChevronUp, X, MoreHorizontal,
  Sun, Moon, Monitor, Command, Wifi, WifiOff, Loader2, Building2, FolderTree,
  Activity, Layers, Grid3x3, Ruler, Calculator, Box, Spline, Waypoints, Frame,
  TriangleRight, Network, GitBranch, Hammer, ArrowRightLeft, Columns3, Warehouse,
  PanelLeft, PanelRight, PanelBottom, Eye, EyeOff, Focus, Download, Upload, Copy,
  Trash2, Pencil, Check, ArrowRight, ArrowLeft, Info, AlertCircle, Play, RotateCcw,
  Maximize2, Minimize2, ChevronsUpDown, Filter, SlidersHorizontal, Table2, Sigma,
  LineChart, Move3d, CircleHelp, ExternalLink, LogIn, LogOut, User, Bell, Star,
  Gauge, Workflow, FileBox, ClipboardCheck, History, Lock, Unlock, Save, Zap,
} from "lucide-react";

const REGISTRY = {
  LayoutDashboard, FolderKanban, Boxes, Cpu, ShieldCheck, FileText, FolderOpen, Settings,
  Search, Plus, ChevronRight, ChevronDown, ChevronLeft, ChevronUp, X, MoreHorizontal,
  Sun, Moon, Monitor, Command, Wifi, WifiOff, Loader2, Building2, FolderTree, Activity,
  Layers, Grid3x3, Ruler, Calculator, Box, Spline, Waypoints, Frame, TriangleRight,
  Network, GitBranch, Hammer, ArrowRightLeft, Columns3, Warehouse, PanelLeft, PanelRight,
  PanelBottom, Eye, EyeOff, Focus, Download, Upload, Copy, Trash2, Pencil, Check,
  ArrowRight, ArrowLeft, Info, AlertCircle, Play, RotateCcw, Maximize2, Minimize2,
  ChevronsUpDown, Filter, SlidersHorizontal, Table2, Sigma, LineChart, Move3d, CircleHelp,
  ExternalLink, LogIn, LogOut, User, Bell, Star, Gauge, Workflow, FileBox, ClipboardCheck,
  History, Lock, Unlock, Save, Zap,
  // kebab aliases used by status maps
  "check-circle": CheckCircle2,
  "x-circle": XCircle,
  "alert-triangle": AlertTriangle,
  "circle-dashed": CircleDashed,
  "minus-circle": MinusCircle,
};

export function Icon({ name, size = 16, className, ...props }) {
  const Cmp = REGISTRY[name];
  if (!Cmp) return null;
  return <Cmp size={size} className={className} aria-hidden="true" {...props} />;
}

export { REGISTRY as ICONS };
