class AppError(Exception):
    """Business error with an HTTP status and stable code (rendered by the API layer and views)."""

    def __init__(self, code: str, message: str, status: int = 400, details=None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status = status
        self.details = details


def not_found(what="Resource"):
    return AppError("NOT_FOUND", f"{what} not found", 404)


def forbidden(msg="You do not have permission to do this"):
    return AppError("FORBIDDEN", msg, 403)


def bad_request(msg, details=None):
    return AppError("BAD_REQUEST", msg, 400, details)


def conflict(msg, details=None):
    return AppError("CONFLICT", msg, 409, details)
