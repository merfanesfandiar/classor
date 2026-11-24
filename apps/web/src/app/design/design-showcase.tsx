"use client";

import { useState } from "react";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  DropdownMenu,
  EmptyState,
  ErrorState,
  Input,
  Progress,
  Select,
  Sheet,
  Skeleton,
  Switch,
  Tabs,
  Textarea,
  Tooltip,
  TooltipProvider,
} from "@classor/ui";
import { Mic, MoreHorizontal } from "lucide-react";
import { fa } from "@/i18n/fa";
import { useToast } from "@classor/ui";

const SELECT_OPTIONS = [
  { value: "a", label: "ریاضی ۱" },
  { value: "b", label: "فیزیک ۱" },
  { value: "c", label: "برنامه‌نویسی" },
];

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section className="space-y-4">
      <h2 className="font-display text-lg font-semibold text-fg">{title}</h2>
      <div className="rounded-md border border-border bg-surface p-6">
        {children}
      </div>
    </section>
  );
}

export function DesignShowcase(): React.JSX.Element {
  const [checked, setChecked] = useState(false);
  const [on, setOn] = useState(true);
  const [value, setValue] = useState("a");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const { toast } = useToast();

  return (
    <TooltipProvider>
      <main
        id="main"
        className="mx-auto w-full max-w-5xl space-y-8 px-4 py-8 md:px-6"
      >
        <header className="space-y-1">
          <h1 className="font-display text-xl font-semibold text-fg">
            {fa.design.title}
          </h1>
          <p className="text-sm text-fg-secondary">{fa.design.subtitle}</p>
        </header>

        <Section title="Buttons">
          <div className="flex flex-wrap items-center gap-3">
            <Button>اصلی</Button>
            <Button variant="secondary">ثانویه</Button>
            <Button variant="ghost">شبح</Button>
            <Button variant="danger">خطر</Button>
            <Button loading>در حال بارگذاری</Button>
            <Button disabled>غیرفعال</Button>
            <Button size="sm">کوچک</Button>
            <Button size="lg">بزرگ</Button>
          </div>
        </Section>

        <Section title="Inputs">
          <div className="grid gap-4 md:grid-cols-2">
            <Input placeholder="ورودی متن" />
            <Input invalid aria-invalid placeholder="ورودی با خطا" />
            <Input disabled placeholder="غیرفعال" />
            <Textarea placeholder="متن چندخطی" />
          </div>
        </Section>

        <Section title="Select">
          <Select
            options={SELECT_OPTIONS}
            value={value}
            onValueChange={setValue}
            placeholder="انتخاب کن"
          />
        </Section>

        <Section title="Toggles">
          <div className="space-y-3">
            <Checkbox
              label="پذیرفتن شرایط"
              checked={checked}
              onCheckedChange={setChecked}
            />
            <Switch label="اعلان‌ها" checked={on} onCheckedChange={setOn} />
          </div>
        </Section>

        <Section title="Tabs">
          <Tabs
            items={[
              {
                value: "a",
                label: "جزوه",
                content: (
                  <p className="text-sm text-fg-secondary">محتوای جزوه</p>
                ),
              },
              {
                value: "b",
                label: "پرسش",
                content: (
                  <p className="text-sm text-fg-secondary">محتوای پرسش</p>
                ),
              },
            ]}
          />
        </Section>

        <Section title="Overlay">
          <div className="flex flex-wrap gap-3">
            <Dialog
              open={dialogOpen}
              onOpenChange={setDialogOpen}
              title="عنوان گفتگو"
              description="توضیح کوتاه"
              closeLabel={fa.common.close}
              trigger={<Button variant="secondary">گفتگو</Button>}
            >
              <p className="text-sm text-fg-secondary">محتوای گفتگو</p>
            </Dialog>
            <Sheet
              open={sheetOpen}
              onOpenChange={setSheetOpen}
              title="عنوان کشو"
              closeLabel={fa.common.close}
              trigger={<Button variant="secondary">کشو</Button>}
              side="bottom"
            >
              <p className="text-sm text-fg-secondary">محتوای کشو</p>
            </Sheet>
            <DropdownMenu
              trigger={
                <button
                  type="button"
                  className="flex size-11 items-center justify-center rounded-md hover:bg-surface-2"
                >
                  <MoreHorizontal size={20} strokeWidth={1.5} aria-hidden />
                </button>
              }
              label="گزینه‌ها"
              items={[
                { label: "ویرایش", onSelect: () => undefined },
                { label: "حذف", onSelect: () => undefined, danger: true },
              ]}
            />
            <Tooltip content="راهنمای کوتاه">
              <Button variant="ghost" size="sm">
                راهنما
              </Button>
            </Tooltip>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                toast({
                  title: "ذخیره شد",
                  description: "تغییرات با موفقیت ثبت شد.",
                  variant: "success",
                });
              }}
            >
              نمایش اعلان
            </Button>
          </div>
        </Section>

        <Section title="Badges">
          <div className="flex flex-wrap gap-2">
            <Badge>خنثی</Badge>
            <Badge variant="accent">تأکید</Badge>
            <Badge variant="info">اطلاع</Badge>
            <Badge variant="success">موفق</Badge>
            <Badge variant="warning">هشدار</Badge>
            <Badge variant="danger">خطا</Badge>
          </div>
        </Section>

        <Section title="Avatar">
          <div className="flex items-center gap-3">
            <Avatar name="علی" />
            <Avatar name="مریم" size="sm" />
            <Avatar name="رضا" size="lg" />
          </div>
        </Section>

        <Section title="Card">
          <Card>
            <p className="text-sm text-fg-secondary">
              محتوای کارت با بوردر و بدون سایه در حالت عادی.
            </p>
          </Card>
        </Section>

        <Section title="Skeleton & Progress">
          <div className="space-y-4">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-10 w-full" />
            <Progress value={35} label="پیشرفت ۳۵ درصد" />
            <Progress label="در حال پردازش" />
          </div>
        </Section>

        <Section title="Empty & Error states">
          <div className="grid gap-6 md:grid-cols-2">
            <EmptyState
              icon={Mic}
              title={fa.dashboard.emptyTitle}
              body={fa.dashboard.emptyBody}
            />
            <ErrorState
              title="بارگذاری کامل نشد"
              body="اینترنتت را بررسی کن و دوباره بزن."
              requestId="req-123"
            />
          </div>
        </Section>
      </main>
    </TooltipProvider>
  );
}
