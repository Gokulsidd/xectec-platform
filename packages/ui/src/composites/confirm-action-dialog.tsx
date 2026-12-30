"use client";

import * as React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../primitives/dialog";
import { Button } from "../primitives/button";
import { Label } from "../primitives/label";
import { Textarea } from "../primitives/textarea";

export interface ConfirmActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  isPending?: boolean;
  onConfirm: (reason: string) => void | Promise<void>;
}

export function ConfirmActionDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  requireReason = false,
  reasonLabel = "Audit reason",
  reasonPlaceholder = "Explain why this action is being taken...",
  isPending = false,
  onConfirm,
}: ConfirmActionDialogProps) {
  const [reason, setReason] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) {
      setReason("");
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reason.trim();
    if (requireReason && trimmed.length < 4) {
      setError("Please provide a brief audit reason (at least 4 characters).");
      return;
    }
    setError(null);
    await onConfirm(trimmed);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={handleSubmit} noValidate>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>

          {requireReason && (
            <div className="mt-4 space-y-1.5">
              <Label htmlFor="confirm-action-reason">
                {reasonLabel}{" "}
                <span className="text-[var(--xt-danger)]">*</span>
              </Label>
              <Textarea
                id="confirm-action-reason"
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                  if (error) setError(null);
                }}
                placeholder={reasonPlaceholder}
                aria-invalid={Boolean(error)}
              />
              {error && (
                <p role="alert" className="text-xs font-medium text-[var(--xt-danger)]">
                  {error}
                </p>
              )}
            </div>
          )}

          <DialogFooter className="mt-5">
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={isPending}
            >
              {cancelLabel}
            </Button>
            <Button
              type="submit"
              variant={destructive ? "danger" : "primary"}
              disabled={isPending}
            >
              {isPending ? "Processing..." : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
