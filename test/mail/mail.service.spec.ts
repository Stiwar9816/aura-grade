import { Test, TestingModule } from '@nestjs/testing';
import { MailService } from 'src/mail/mail.service';
import { User } from 'src/user/entities/user.entity';
import { DocumentType, UserRoles } from 'src/auth/enums';
import { RESEND_CLIENT } from 'src/mail/resend.constants';
import { InstitutionApprovalStatus } from 'src/institution';
import { Assignment } from 'src/assignment/entities/assignment.entity';
import { Evaluation } from 'src/evaluation/entities/evaluation.entity';
import { envs } from 'src/config';

describe('MailService', () => {
  let service: MailService;

  const mockUser: User = {
    id: '123e4567-e89b-12d3-a456-426614174000',
    name: 'John',
    last_name: 'Doe',
    document_type: DocumentType.CITIZENSHIP_CARD,
    document_num: 123456789,
    phone: 3001234567,
    email: 'john.doe@example.com',
    password: 'hashedPassword123',
    isActive: true,
    role: UserRoles.Estudiante,
    approvalStatus: InstitutionApprovalStatus.APPROVED,
    institutionId: 'f1d24f6e-b766-4e3f-a1c9-4d4c0a58ad31',
    institution: {
      id: 'f1d24f6e-b766-4e3f-a1c9-4d4c0a58ad31',
      name: 'Universidad Aura',
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    authVersion: 1,
    isPlatformAdmin: false,
    checkFieldsBeforeInsert: jest.fn(),
    checkFieldsBeforeUpdate: jest.fn(),
  };

  const mockResend = {
    emails: {
      send: jest.fn(),
    },
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MailService,
        {
          provide: RESEND_CLIENT,
          useValue: mockResend,
        },
      ],
    }).compile();

    service = module.get<MailService>(MailService);

    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('security emails', () => {
    beforeEach(() =>
      mockResend.emails.send.mockResolvedValue({ data: { id: 'mail' }, error: null })
    );
    const sent = () => mockResend.emails.send.mock.calls[0][0];

    it('sends the registration notice with its Resend template and no password', async () => {
      await service.sendUserConfirmation(mockUser);
      expect(sent()).toMatchObject({
        to: mockUser.email,
        template: {
          id: envs.resend_confirmation_template_id,
          variables: {
            name: 'John Doe',
            email: mockUser.email,
            app_name: envs.app_name,
            url_app: envs.frontend_url,
          },
        },
      });
      expect(JSON.stringify(sent())).not.toContain(mockUser.password);
    });

    it('sends the approval notice with its Resend template', async () => {
      await service.sendAccountApproved(mockUser);
      expect(sent()).toMatchObject({
        subject: expect.stringContaining('aprobada'),
        template: {
          id: envs.resend_account_approved_template_id,
          variables: {
            name: 'John Doe',
            email: mockUser.email,
            app_name: envs.app_name,
            url_app: envs.frontend_url,
          },
        },
      });
    });

    it('sends the password change notice with its Resend template and no password', async () => {
      await service.sendUpdatePassword(mockUser);
      expect(sent().template.id).toBe(envs.resend_update_password_template_id);
      expect(JSON.stringify(sent())).not.toContain(mockUser.password);
    });

    it('sends exactly the variable names each security template uses', async () => {
      await service.sendUserConfirmation(mockUser);
      await service.sendUpdatePassword(mockUser);
      await service.sendResetPassword(mockUser, 'opaque-token');
      expect(
        mockResend.emails.send.mock.calls.map(([payload]) =>
          Object.keys(payload.template.variables).sort()
        )
      ).toEqual([
        ['app_name', 'email', 'name', 'url_app'],
        ['app_name', 'email', 'name', 'url_app'],
        ['app_name', 'email', 'name', 'url_app'],
      ]);
    });

    it('places the reset token in the URL fragment of the template link', async () => {
      await service.sendResetPassword(mockUser, 'opaque-token');
      expect(sent().template).toMatchObject({
        id: envs.resend_reset_password_template_id,
        variables: { url_app: expect.stringContaining('/reset-password#token=opaque-token') },
      });
    });

    it('does not send when the template is not configured', async () => {
      const previous = envs.resend_account_approved_template_id;
      envs.resend_account_approved_template_id = undefined;
      try {
        await expect(service.sendAccountApproved(mockUser)).rejects.toThrow('no está configurada');
        expect(mockResend.emails.send).not.toHaveBeenCalled();
      } finally {
        envs.resend_account_approved_template_id = previous;
      }
    });

    it('reports provider failures', async () => {
      mockResend.emails.send.mockResolvedValue({ error: { message: 'provider detail' } });
      await expect(service.sendUpdatePassword(mockUser)).rejects.toThrow('No se pudo enviar');
    });
  });

  describe('notification emails', () => {
    it('sends a one-time password setup link for an imported user', async () => {
      mockResend.emails.send.mockResolvedValue({ data: { id: 'email-id' }, error: null });

      await service.sendUserInvitation(mockUser, 'invitation-token', 'user-import-id');

      expect(mockResend.emails.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: mockUser.email,
          subject: expect.stringContaining('Activa tu cuenta'),
          template: expect.objectContaining({
            variables: expect.objectContaining({
              invitationUrl: expect.stringContaining('/create-password?token=invitation-token'),
            }),
          }),
        }),
        { idempotencyKey: 'user-import-id' }
      );
    });

    it('sends exactly the variable names each Resend template expects', async () => {
      mockResend.emails.send.mockResolvedValue({ data: { id: 'email-id' }, error: null });
      const previousTemplateId = envs.resend_task_reminder_template_id;
      envs.resend_task_reminder_template_id = 'task-reminder-test';
      const assignment = {
        id: 'assignment-id',
        title: 'Ensayo final',
        dueDate: new Date('2026-08-17T15:00:00.000Z'),
      } as Assignment;
      try {
        await service.sendNewSubmissionNotification(mockUser, mockUser, assignment);
        await service.sendGradePublishedNotification(mockUser, assignment, {
          totalScore: 4.5,
        } as Evaluation);
        await service.sendAssignmentReminderNotification(mockUser, assignment);
        expect(
          mockResend.emails.send.mock.calls.map(([payload]) =>
            Object.keys(payload.template.variables).sort()
          )
        ).toEqual([
          ['assignmentTitle', 'studentName', 'url_app'],
          ['assignment_title', 'score', 'student_name', 'url_app'],
          ['assignment_title', 'dueDate', 'student_name', 'url_assignment'],
        ]);
      } finally {
        envs.resend_task_reminder_template_id = previousTemplateId;
      }
    });

    it('sends a templated new submission notification', async () => {
      mockResend.emails.send.mockResolvedValue({ data: { id: 'email-id' }, error: null });
      envs.resend_new_submission_template_id = 'new-submission-test';

      await service.sendNewSubmissionNotification(
        mockUser,
        { ...mockUser, name: 'Ana', last_name: 'Estudiante' } as User,
        { title: 'Ensayo final' } as Assignment
      );

      expect(mockResend.emails.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: mockUser.email,
          subject: expect.stringContaining('Nueva entrega'),
          template: expect.objectContaining({
            variables: expect.objectContaining({
              studentName: 'Ana Estudiante',
              assignmentTitle: 'Ensayo final',
            }),
          }),
        })
      );
    });

    it('uses a stable Resend idempotency key for retry-safe notification email', async () => {
      mockResend.emails.send.mockResolvedValue({ data: { id: 'email-id' }, error: null });

      await service.sendNewSubmissionNotification(
        mockUser,
        { ...mockUser, name: 'Ana', last_name: 'Estudiante' } as User,
        { title: 'Ensayo final' } as Assignment,
        'new-submission-submission-id-email'
      );

      expect(mockResend.emails.send).toHaveBeenCalledWith(expect.any(Object), {
        idempotencyKey: 'new-submission-submission-id-email',
      });
    });

    it('uses the assignment and evaluation entities in the published grade notification', async () => {
      mockResend.emails.send.mockResolvedValue({ data: { id: 'email-id' }, error: null });
      const assignment = { title: 'Ensayo final' } as Assignment;
      const evaluation = { totalScore: 4.5 } as Evaluation;

      await service.sendGradePublishedNotification(mockUser, assignment, evaluation);

      expect(mockResend.emails.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: mockUser.email,
          subject: 'Calificación publicada: Ensayo final',
          template: expect.objectContaining({
            variables: expect.objectContaining({
              assignment_title: 'Ensayo final',
              score: 4.5,
            }),
          }),
        })
      );
    });

    it('sends the score as a number when the decimal column arrives as a string', async () => {
      mockResend.emails.send.mockResolvedValue({ data: { id: 'email-id' }, error: null });
      const assignment = { title: 'ACTIVIDAD 1' } as Assignment;
      const evaluation = { totalScore: '0.00' } as unknown as Evaluation;

      await service.sendGradePublishedNotification(mockUser, assignment, evaluation);

      expect(mockResend.emails.send).toHaveBeenCalledWith(
        expect.objectContaining({
          template: expect.objectContaining({
            variables: expect.objectContaining({ score: 0 }),
          }),
        })
      );
    });

    it('sends a plain-text assignment reminder with a direct upload link', async () => {
      mockResend.emails.send.mockResolvedValue({ data: { id: 'email-id' }, error: null });
      const assignment = {
        id: 'assignment-id',
        title: 'Ensayo final',
        dueDate: new Date('2026-08-17T15:00:00.000Z'),
      } as Assignment;

      await service.sendAssignmentReminderNotification(
        mockUser,
        assignment,
        'assignment-reminder-email'
      );

      expect(mockResend.emails.send).toHaveBeenCalledWith(
        expect.objectContaining({
          to: mockUser.email,
          subject: 'Recordatorio de entrega: Ensayo final',
          template: expect.objectContaining({
            variables: expect.objectContaining({
              url_assignment: expect.stringContaining('/upload?assignment=assignment-id'),
            }),
          }),
        }),
        { idempotencyKey: 'assignment-reminder-email' }
      );
    });

    it('uses the optional Resend template when it is configured', async () => {
      mockResend.emails.send.mockResolvedValue({ data: { id: 'email-id' }, error: null });
      envs.resend_task_reminder_template_id = 'assignment-reminder-test';
      const assignment = {
        id: 'assignment-id',
        title: 'Ensayo final',
        dueDate: new Date('2026-08-17T15:00:00.000Z'),
      } as Assignment;

      try {
        await service.sendAssignmentReminderNotification(mockUser, assignment);

        expect(mockResend.emails.send).toHaveBeenCalledWith(
          expect.objectContaining({
            template: expect.objectContaining({
              id: 'assignment-reminder-test',
              variables: expect.objectContaining({
                assignment_title: 'Ensayo final',
                url_assignment: expect.stringContaining('/upload?assignment=assignment-id'),
              }),
            }),
          })
        );
      } finally {
        envs.resend_task_reminder_template_id = undefined;
      }
    });
  });
});
