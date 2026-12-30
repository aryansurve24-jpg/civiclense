import logging
import smtplib
from dataclasses import dataclass
from email.message import EmailMessage
from app.core.config import settings

logger = logging.getLogger("civiclens.email")


@dataclass(frozen=True)
class EmailDeliveryResult:
    email_sent: bool
    status: str  # "sent" | "not_configured" | "failed"
    message: str
    dev_link: str | None = None


def send_email(
    *,
    to_email: str,
    subject: str,
    body_text: str,
    action_url: str | None = None,
) -> EmailDeliveryResult:
    """
    Sends email via SMTP when configured. When SMTP is not configured, honestly reports
    `email_sent=False` rather than pretending a message was delivered.
    """
    if not settings.smtp_configured:
        dev_link = (
            action_url
            if (not settings.is_production and settings.expose_dev_email_links)
            else None
        )
        logger.info(
            "Email NOT sent (SMTP not configured) | to=%s | subject=%s",
            to_email,
            subject,
        )
        return EmailDeliveryResult(
            email_sent=False,
            status="not_configured",
            message=(
                "Email provider is not configured on this server. "
                "Configure SMTP_* environment variables for live delivery."
            ),
            dev_link=dev_link,
        )

    msg = EmailMessage()
    msg["From"] = settings.smtp_from
    msg["To"] = to_email
    msg["Subject"] = subject
    msg.set_content(body_text)

    try:
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as server:
            if settings.smtp_use_tls:
                server.starttls()
            if settings.smtp_user and settings.smtp_password:
                server.login(settings.smtp_user, settings.smtp_password)
            server.send_message(msg)
        return EmailDeliveryResult(
            email_sent=True,
            status="sent",
            message="Email delivered via configured SMTP provider.",
        )
    except Exception as exc:
        logger.exception("SMTP delivery failed for %s: %s", to_email, exc)
        return EmailDeliveryResult(
            email_sent=False,
            status="failed",
            message="Configured SMTP server failed to send the email.",
        )
