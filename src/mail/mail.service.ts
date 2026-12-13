import { Inject, Injectable, InternalServerErrorException } from '@nestjs/common';
import { Resend } from 'resend';
import { envs } from 'src/config';
import { User } from 'src/user/entities/user.entity';
import { RESEND_CLIENT } from './resend.constants';
import { Assignment } from 'src/assignment/entities/assignment.entity';
import { Evaluation } from 'src/evaluation/entities/evaluation.entity';

type MailTemplateVariables = Record<string, string | number>;

@Injectable()
export class MailService {
  constructor(@Inject(RESEND_CLIENT) private readonly resend: Resend) {}

  async sendUserConfirmation(user: User) {
    await this.sendEmail({
      to: user.email,
      subject: `Bienvenid@ a ${envs.app_name}`,
      templateId: envs.resend_confirmation_template_id,
      variables: {
        name: `${user.name} ${user.last_name}`,
        email: user.email,
        app_name: envs.app_name,
        url_app: envs.frontend_url,
      },
    });
  }

  async sendAccountApproved(user: User) {
    await this.sendEmail({
      to: user.email,
      subject: `Tu cuenta en ${envs.app_name} fue aprobada`,
      templateId: envs.resend_account_approved_template_id,
      variables: {
        name: `${user.name} ${user.last_name}`,
        email: user.email,
        app_name: envs.app_name,
        url_app: envs.frontend_url,
      },
    });
  }

  async sendUpdatePassword(user: User) {
    await this.sendEmail({
      to: user.email,
      subject: 'Tu contraseña fue actualizada',
      templateId: envs.resend_update_password_template_id,
      variables: {
        name: `${user.name} ${user.last_name}`,
        email: user.email,
        app_name: envs.app_name,
        url_app: envs.frontend_url,
      },
    });
  }

  async sendResetPassword(user: User, token: string) {
    const url_app = `${envs.frontend_url.replace(/\/+$/, '')}/reset-password#token=${encodeURIComponent(token)}`;
    await this.sendEmail({
      to: user.email,
      subject: `Restablece tu contraseña de ${envs.app_name}`,
      templateId: envs.resend_reset_password_template_id,
      variables: {
        name: `${user.name} ${user.last_name}`,
        email: user.email,
        app_name: envs.app_name,
        url_app,
      },
    });
  }

  async sendUserInvitation(user: User, token: string, idempotencyKey?: string) {
    const invitationUrl = `${envs.frontend_url.replace(/\/+$/, '')}/create-password?token=${encodeURIComponent(token)}`;
    await this.sendEmail({
      to: user.email,
      subject: `Activa tu cuenta en ${envs.app_name}`,
      templateId: envs.resend_user_invitation_template_id,
      idempotencyKey,
      variables: {
        name: `${user.name} ${user.last_name}`,
        app_name: envs.app_name,
        invitationUrl,
      },
    });
  }

  async sendNewSubmissionNotification(
    teacher: User,
    student: User,
    assignment: Assignment,
    idempotencyKey?: string
  ) {
    await this.sendEmail({
      to: teacher.email,
      subject: `Nueva entrega en ${assignment.title}`,
      templateId: envs.resend_new_submission_template_id,
      idempotencyKey,
      variables: {
        studentName: `${student.name} ${student.last_name}`,
        assignmentTitle: assignment.title,
        url_app: envs.frontend_url,
      },
    });
  }

  async sendGradePublishedNotification(
    student: User,
    assignment: Assignment,
    score: Evaluation,
    idempotencyKey?: string
  ) {
    await this.sendEmail({
      to: student.email,
      subject: `Calificación publicada: ${assignment.title}`,
      templateId: envs.resend_grade_published_template_id,
      idempotencyKey,
      variables: {
        student_name: `${student.name} ${student.last_name}`,
        assignment_title: assignment.title,
        // La columna decimal llega como string desde PostgreSQL; la plantilla espera number.
        score: Number(score.totalScore),
        url_app: envs.frontend_url,
      },
    });
  }

  async sendAssignmentReminderNotification(
    student: User,
    assignment: Assignment,
    idempotencyKey?: string
  ) {
    const dueDate = new Intl.DateTimeFormat('es-CO', {
      dateStyle: 'full',
      timeStyle: 'short',
      timeZone: 'America/Bogota',
    }).format(assignment.dueDate);
    const assignmentUrl = `${envs.frontend_url.replace(/\/+$/, '')}/upload?assignment=${assignment.id}`;
    if (envs.resend_task_reminder_template_id) {
      await this.sendEmail({
        to: student.email,
        subject: `Recordatorio de entrega: ${assignment.title}`,
        templateId: envs.resend_task_reminder_template_id,
        idempotencyKey,
        variables: {
          student_name: `${student.name} ${student.last_name}`,
          assignment_title: assignment.title,
          dueDate,
          url_assignment: assignmentUrl,
        },
      });
      return;
    }

    const payload = {
      from: envs.mail_from,
      to: student.email,
      subject: `Recordatorio de entrega: ${assignment.title}`,
      text: [
        `Hola ${student.name} ${student.last_name},`,
        '',
        `La tarea "${assignment.title}" vence ${dueDate} y aún no registras una entrega.`,
        `Puedes entregarla en ${assignmentUrl}`,
      ].join('\n'),
    };
    const { error } = idempotencyKey
      ? await this.resend.emails.send(payload, { idempotencyKey })
      : await this.resend.emails.send(payload);
    if (error)
      throw new InternalServerErrorException(`No se pudo enviar el correo: ${error.message}`);
  }

  private async sendEmail({
    to,
    subject,
    templateId,
    variables,
    idempotencyKey,
  }: {
    to: string;
    subject: string;
    templateId?: string;
    variables: MailTemplateVariables;
    idempotencyKey?: string;
  }) {
    if (!templateId)
      throw new InternalServerErrorException('La plantilla de este correo no está configurada.');
    const payload = {
      from: envs.mail_from,
      to,
      subject,
      template: {
        id: templateId,
        variables,
      },
    };
    const { error } = idempotencyKey
      ? await this.resend.emails.send(payload, { idempotencyKey })
      : await this.resend.emails.send(payload);

    if (error) {
      throw new InternalServerErrorException(`No se pudo enviar el correo: ${error.message}`);
    }
  }
}
