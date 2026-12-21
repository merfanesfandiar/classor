"""Token budget accounting for note generation.

Budgets are a product safety rail, not an optimization: a runaway prompt or a
provider that reports absurd token counts must stop the job before it becomes
an expensive surprise. Limits are configured per lecture and per user; the
pipeline owns the per-lecture counter, the web app owns the per-user total.
"""

from __future__ import annotations


class BudgetExceededError(Exception):
    """Raised when a generation run would exceed its token budget.

    `code` is a stable machine-readable reason; the web app maps it to a calm
    Persian message. No prompt or transcript content is included.
    """

    code = "BUDGET_EXCEEDED"

    def __init__(self, limit: int, used: int) -> None:
        super().__init__(f"token budget exceeded: used={used} limit={limit}")
        self.limit = limit
        self.used = used


class TokenBudget:
    """Tracks tokens spent by one generation run.

    A limit of 0 means unlimited (the development default). Cached LLM calls
    cost nothing, so the caller charges only fresh calls.
    """

    def __init__(self, limit: int = 0) -> None:
        self.limit = max(0, limit)
        self.input_tokens = 0
        self.output_tokens = 0

    @property
    def used(self) -> int:
        return self.input_tokens + self.output_tokens

    @property
    def remaining(self) -> int:
        if self.limit == 0:
            return -1
        return max(0, self.limit - self.used)

    def charge(self, input_tokens: int, output_tokens: int) -> None:
        """Record a fresh call and fail fast if the limit is crossed."""
        self.input_tokens += max(0, input_tokens)
        self.output_tokens += max(0, output_tokens)
        if self.limit and self.used > self.limit:
            raise BudgetExceededError(limit=self.limit, used=self.used)

    def check(self) -> None:
        """Fail before starting another call when the budget is already gone."""
        if self.limit and self.used >= self.limit:
            raise BudgetExceededError(limit=self.limit, used=self.used)
