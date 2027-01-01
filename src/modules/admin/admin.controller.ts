import { NextFunction, Request, Response } from "express";
import { AppError } from "../../errors/app-error";
import { requireParam } from "../../lib/params";
import { adminActionService } from "./admin-action.service";
import { adminReadService } from "./admin.service";
import { AdminListQuery } from "./admin.validator";

function requireAdminId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required");
  }
  return req.user.id;
}

function listQuery(req: Request): AdminListQuery {
  return req.validatedQuery as AdminListQuery;
}

export const adminController = {
  async overview(_req: Request, res: Response, next: NextFunction) {
    try {
      const overview = await adminReadService.overview();
      res.json({ overview });
    } catch (error) {
      next(error);
    }
  },

  async listUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminReadService.listUsers(listQuery(req));
      res.json(result);
    } catch (error) {
      next(error);
    }
  },

  async getUser(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await adminReadService.getUser(requireParam(req.params.id, "id"));
      res.json({ user });
    } catch (error) {
      next(error);
    }
  },

  async listUserAccounts(req: Request, res: Response, next: NextFunction) {
    try {
      const accounts = await adminReadService.listUserAccounts(requireParam(req.params.id, "id"));
      res.json({ accounts });
    } catch (error) {
      next(error);
    }
  },

  async getUserKyc(req: Request, res: Response, next: NextFunction) {
    try {
      const profile = await adminReadService.getUserKyc(requireParam(req.params.id, "id"));
      res.json(profile);
    } catch (error) {
      next(error);
    }
  },

  async listUserTransactions(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminReadService.listUserTransactions(
        requireParam(req.params.id, "id"),
        listQuery(req)
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  },

  async listUserAuditLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminReadService.listUserAuditLogs(
        requireParam(req.params.id, "id"),
        listQuery(req)
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  },

  async listAccounts(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminReadService.listAccounts(listQuery(req));
      res.json(result);
    } catch (error) {
      next(error);
    }
  },

  async getAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const account = await adminReadService.getAccount(requireParam(req.params.id, "id"));
      res.json({ account });
    } catch (error) {
      next(error);
    }
  },

  async listAccountLedger(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminReadService.listAccountLedger(
        requireParam(req.params.id, "id"),
        listQuery(req)
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  },

  async listTransfers(req: Request, res: Response, next: NextFunction) {
    try {
      res.json(await adminReadService.listTransfers(listQuery(req)));
    } catch (error) {
      next(error);
    }
  },

  async getTransfer(req: Request, res: Response, next: NextFunction) {
    try {
      const transfer = await adminReadService.getTransfer(requireParam(req.params.id, "id"));
      res.json({ transfer });
    } catch (error) {
      next(error);
    }
  },

  async listDeposits(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminReadService.listExternalTransactions("DEPOSIT", listQuery(req));
      res.json({ deposits: result.items, pagination: result.pagination });
    } catch (error) {
      next(error);
    }
  },

  async getDeposit(req: Request, res: Response, next: NextFunction) {
    try {
      const deposit = await adminReadService.getExternalTransaction(
        "DEPOSIT",
        requireParam(req.params.id, "id")
      );
      res.json({ deposit });
    } catch (error) {
      next(error);
    }
  },

  async listWithdrawals(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminReadService.listExternalTransactions("WITHDRAWAL", listQuery(req));
      res.json({ withdrawals: result.items, pagination: result.pagination });
    } catch (error) {
      next(error);
    }
  },

  async getWithdrawal(req: Request, res: Response, next: NextFunction) {
    try {
      const withdrawal = await adminReadService.getExternalTransaction(
        "WITHDRAWAL",
        requireParam(req.params.id, "id")
      );
      res.json({ withdrawal });
    } catch (error) {
      next(error);
    }
  },

  async listKyc(req: Request, res: Response, next: NextFunction) {
    try {
      res.json(await adminReadService.listKyc(listQuery(req)));
    } catch (error) {
      next(error);
    }
  },

  async getKyc(req: Request, res: Response, next: NextFunction) {
    try {
      const kyc = await adminReadService.getKyc(requireParam(req.params.id, "id"));
      res.json({ kyc });
    } catch (error) {
      next(error);
    }
  },

  async listVirtualAccounts(req: Request, res: Response, next: NextFunction) {
    try {
      res.json(await adminReadService.listVirtualAccounts(listQuery(req)));
    } catch (error) {
      next(error);
    }
  },

  async getVirtualAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const virtualAccount = await adminReadService.getVirtualAccount(
        requireParam(req.params.id, "id")
      );
      res.json({ virtualAccount });
    } catch (error) {
      next(error);
    }
  },

  async listWithdrawalAccounts(req: Request, res: Response, next: NextFunction) {
    try {
      res.json(await adminReadService.listWithdrawalAccounts(listQuery(req)));
    } catch (error) {
      next(error);
    }
  },

  async getWithdrawalAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const withdrawalAccount = await adminReadService.getWithdrawalAccount(
        requireParam(req.params.id, "id")
      );
      res.json({ withdrawalAccount });
    } catch (error) {
      next(error);
    }
  },

  async listWebhooks(req: Request, res: Response, next: NextFunction) {
    try {
      res.json(await adminReadService.listWebhooks(listQuery(req)));
    } catch (error) {
      next(error);
    }
  },

  async getWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      const webhook = await adminReadService.getWebhook(requireParam(req.params.id, "id"));
      res.json({ webhook });
    } catch (error) {
      next(error);
    }
  },

  async listAuditLogs(req: Request, res: Response, next: NextFunction) {
    try {
      res.json(await adminReadService.listAuditLogs(listQuery(req)));
    } catch (error) {
      next(error);
    }
  },

  async getAuditLog(req: Request, res: Response, next: NextFunction) {
    try {
      const auditLog = await adminReadService.getAuditLog(requireParam(req.params.id, "id"));
      res.json({ auditLog });
    } catch (error) {
      next(error);
    }
  },

  async freezeAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const account = await adminActionService.freezeAccount(
        requireAdminId(req),
        requireParam(req.params.id, "id"),
        req.body?.reason
      );
      res.json({ account });
    } catch (error) {
      next(error);
    }
  },

  async unfreezeAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const account = await adminActionService.unfreezeAccount(
        requireAdminId(req),
        requireParam(req.params.id, "id"),
        req.body?.reason
      );
      res.json({ account });
    } catch (error) {
      next(error);
    }
  },

  async refreshWithdrawal(req: Request, res: Response, next: NextFunction) {
    try {
      const withdrawal = await adminActionService.refreshWithdrawal(
        requireAdminId(req),
        requireParam(req.params.id, "id")
      );
      res.json({ withdrawal });
    } catch (error) {
      next(error);
    }
  },

  async retryWebhook(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminActionService.retryWebhook(
        requireAdminId(req),
        requireParam(req.params.id, "id")
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  },
};
