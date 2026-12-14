"use client";

import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";
import { linkLabelToNearbyControl } from "@/lib/label-link";

const labelVariants = cva(
  "text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
);

const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> & VariantProps<typeof labelVariants>
>(({ className, id, htmlFor, ...props }, ref) => {
  const autoId = React.useId();
  const labelId = id ?? `label-${autoId.replace(/:/g, "")}`;
  const innerRef = React.useRef<HTMLLabelElement | null>(null);
  React.useImperativeHandle(ref, () => innerRef.current as HTMLLabelElement);
  // Labels written without htmlFor still name the field beside them, so
  // screen readers announce "Investing as" instead of an unnamed control.
  React.useEffect(() => {
    if (htmlFor || !innerRef.current) return;
    return linkLabelToNearbyControl(innerRef.current, labelId);
  });
  return (
    <LabelPrimitive.Root
      ref={innerRef}
      id={labelId}
      htmlFor={htmlFor}
      className={cn(labelVariants(), className)}
      {...props}
    />
  );
});
Label.displayName = LabelPrimitive.Root.displayName;

export { Label };
