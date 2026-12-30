export { cn } from "./lib/cn";
export { copyTextSafely } from "./lib/copy";

// Tier 1: shadcn/ui Primitives (Fluent-2 Enterprise themed)
export { Alert, AlertDescription, AlertTitle, type AlertProps } from "./primitives/alert";
export { Badge, badgeVariants, type BadgeProps } from "./primitives/badge";
export { Button, buttonVariants, type ButtonProps } from "./primitives/button";
export {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  type CardProps,
} from "./primitives/card";
export { Checkbox } from "./primitives/checkbox";
export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
} from "./primitives/dialog";
export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./primitives/dropdown-menu";
export { Input, type InputProps } from "./primitives/input";
export { Label } from "./primitives/label";
export { Progress, type ProgressProps } from "./primitives/progress";
export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./primitives/select";
export { Separator } from "./primitives/separator";
export {
  Sheet,
  SheetBody,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetOverlay,
  SheetPortal,
  SheetTitle,
  SheetTrigger,
  type SheetContentProps,
} from "./primitives/sheet";
export { Skeleton } from "./primitives/skeleton";
export { toast, XecTecToaster } from "./primitives/sonner";
export { Switch } from "./primitives/switch";
export {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./primitives/table";
export { Tabs, TabsContent, TabsList, TabsTrigger } from "./primitives/tabs";
export { Textarea, type TextareaProps } from "./primitives/textarea";
export {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "./primitives/tooltip";

// Tier 2: Enterprise Domain-Agnostic Composites
export {
  AppNodeCapacitySelect,
  type AppNodeCapacitySelectProps,
  type AppNodeOption,
} from "./composites/app-node-capacity-select";
export {
  ConfirmActionDialog,
  type ConfirmActionDialogProps,
} from "./composites/confirm-action-dialog";
export { CopyChip, type CopyChipProps } from "./composites/copy-chip";
export {
  DataTableFrame,
  type DataTableFrameProps,
} from "./composites/data-table-frame";
export {
  FilterToolbar,
  type FilterOption,
  type FilterToolbarProps,
} from "./composites/filter-toolbar";
export {
  FormField,
  ValidationSummaryBanner,
  type FormFieldProps,
} from "./composites/form-field";
export { KpiCard, KpiStrip, type KpiCardProps } from "./composites/kpi-card";
export { PageHeader, type PageHeaderProps } from "./composites/page-header";
export { StatusBadge, type StatusBadgeProps } from "./composites/status-badge";
export {
  SubscriptionBanner,
  type SubscriptionBannerProps,
} from "./composites/subscription-banner";
export { UsageMeter, type UsageMeterProps } from "./composites/usage-meter";
export { XecTecLogo } from "./composites/xectec-logo";
