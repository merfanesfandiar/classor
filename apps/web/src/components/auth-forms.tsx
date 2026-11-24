"use client";

import { useState, type SyntheticEvent } from "react";

function formString(data: FormData, key: string): string {
  const value = data.get(key);
  return typeof value === "string" ? value : "";
}
import { useRouter } from "next/navigation";
import { Button, Field, Input } from "@classor/ui";
import { fa } from "@/i18n/fa";
import { apiPost, ApiClientError } from "@/lib/api-client";

interface AuthResponse {
  message: string;
  user?: { id: string; email: string } | null;
}

function useAuthForm(): {
  pending: boolean;
  error: string | null;
  fieldError: string | undefined;
  run: (fn: () => Promise<void>) => Promise<void>;
} {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);

  async function run(fn: () => Promise<void>): Promise<void> {
    setPending(true);
    setError(null);
    setFieldError(undefined);
    try {
      await fn();
    } catch (caught) {
      if (caught instanceof ApiClientError) {
        setError(caught.message);
        setFieldError(caught.detail?.password);
      } else {
        setError(fa.errors.internal);
      }
    } finally {
      setPending(false);
    }
  }

  return { pending, error, fieldError, run };
}

function FormError({ message }: { message: string }): React.JSX.Element {
  return (
    <p
      role="alert"
      className="rounded-sm bg-danger-soft px-3 py-2 text-sm text-danger"
    >
      {message}
    </p>
  );
}

export function SignupForm(): React.JSX.Element {
  const router = useRouter();
  const { pending, error, fieldError, run } = useAuthForm();
  const [notice, setNotice] = useState<string | null>(null);

  function onSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(async () => {
      const result = await apiPost<AuthResponse>("/api/v1/auth/signup", {
        email: formString(data, "email"),
        password: formString(data, "password"),
      });
      if (result.user) {
        router.push("/dashboard");
        router.refresh();
      } else {
        setNotice(result.message);
      }
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Field label={fa.auth.emailLabel}>
        {({ id }) => (
          <Input
            id={id}
            name="email"
            type="email"
            dir="ltr"
            autoComplete="email"
            required
            placeholder={fa.auth.emailPlaceholder}
          />
        )}
      </Field>
      <Field
        label={fa.auth.passwordLabel}
        hint={fa.auth.passwordHint}
        {...(fieldError ? { error: fieldError } : {})}
      >
        {({ id, describedBy }) => (
          <Input
            id={id}
            name="password"
            type="password"
            dir="ltr"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={128}
            aria-describedby={describedBy}
            invalid={Boolean(fieldError)}
          />
        )}
      </Field>
      {error && <FormError message={error} />}
      {notice && (
        <p
          role="status"
          className="rounded-sm bg-info-soft px-3 py-2 text-sm text-info"
        >
          {notice}
        </p>
      )}
      <Button type="submit" loading={pending} className="w-full">
        {fa.auth.signupSubmit}
      </Button>
    </form>
  );
}

export function LoginForm(): React.JSX.Element {
  const router = useRouter();
  const { pending, error, run } = useAuthForm();

  function onSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(async () => {
      await apiPost<AuthResponse>("/api/v1/auth/login", {
        email: formString(data, "email"),
        password: formString(data, "password"),
      });
      router.push("/dashboard");
      router.refresh();
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Field label={fa.auth.emailLabel}>
        {({ id }) => (
          <Input
            id={id}
            name="email"
            type="email"
            dir="ltr"
            autoComplete="email"
            required
            placeholder={fa.auth.emailPlaceholder}
          />
        )}
      </Field>
      <Field label={fa.auth.passwordLabel}>
        {({ id }) => (
          <Input
            id={id}
            name="password"
            type="password"
            dir="ltr"
            autoComplete="current-password"
            required
            maxLength={128}
          />
        )}
      </Field>
      {error && <FormError message={error} />}
      <Button type="submit" loading={pending} className="w-full">
        {fa.auth.loginSubmit}
      </Button>
    </form>
  );
}

export function ForgotPasswordForm(): React.JSX.Element {
  const { pending, error, run } = useAuthForm();
  const [done, setDone] = useState(false);

  function onSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(async () => {
      await apiPost<AuthResponse>("/api/v1/auth/password-reset/request", {
        email: formString(data, "email"),
      });
      setDone(true);
    });
  }

  if (done) {
    return (
      <p
        role="status"
        className="rounded-sm bg-success-soft px-3 py-2 text-sm text-success"
      >
        {fa.auth.forgotDone}
      </p>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Field label={fa.auth.emailLabel}>
        {({ id }) => (
          <Input
            id={id}
            name="email"
            type="email"
            dir="ltr"
            autoComplete="email"
            required
            placeholder={fa.auth.emailPlaceholder}
          />
        )}
      </Field>
      {error && <FormError message={error} />}
      <Button type="submit" loading={pending} className="w-full">
        {fa.auth.forgotSubmit}
      </Button>
    </form>
  );
}

export function ResetPasswordForm({
  token,
}: {
  token: string;
}): React.JSX.Element {
  const router = useRouter();
  const { pending, error, fieldError, run } = useAuthForm();

  function onSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(async () => {
      await apiPost<AuthResponse>("/api/v1/auth/password-reset/confirm", {
        token,
        password: formString(data, "password"),
      });
      router.push("/dashboard");
      router.refresh();
    });
  }

  if (!token) {
    return <FormError message={fa.auth.resetInvalid} />;
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <Field
        label={fa.auth.newPasswordLabel}
        hint={fa.auth.passwordHint}
        {...(fieldError ? { error: fieldError } : {})}
      >
        {({ id, describedBy }) => (
          <Input
            id={id}
            name="password"
            type="password"
            dir="ltr"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={128}
            aria-describedby={describedBy}
            invalid={Boolean(fieldError)}
          />
        )}
      </Field>
      {error && <FormError message={error} />}
      <Button type="submit" loading={pending} className="w-full">
        {fa.auth.resetSubmit}
      </Button>
    </form>
  );
}
