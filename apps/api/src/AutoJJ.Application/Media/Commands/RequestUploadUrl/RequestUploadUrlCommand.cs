using AutoJJ.Application.Common.Interfaces;
using AutoJJ.Domain.Entities;
using FluentValidation;
using MediatR;
using Microsoft.EntityFrameworkCore;

namespace AutoJJ.Application.Media.Commands.RequestUploadUrl;

public record RequestUploadUrlCommand(
    Guid ProjectId,
    Guid UserId,
    string FileName,
    long FileSize,
    string MimeType,
    string MediaTypeStr
) : IRequest<UploadUrlDto>;

public record UploadUrlDto(string UploadUrl, string StorageKey, Guid MediaFileId);

public class RequestUploadUrlCommandValidator : AbstractValidator<RequestUploadUrlCommand>
{
    private static readonly long MaxVideoBytes = 2L * 1024 * 1024 * 1024; // 2 GB
    private static readonly long MaxAudioBytes = 50L * 1024 * 1024; // 50 MB

    public RequestUploadUrlCommandValidator()
    {
        RuleFor(x => x.ProjectId).NotEmpty();
        RuleFor(x => x.UserId).NotEmpty();
        RuleFor(x => x.FileName).NotEmpty().MaximumLength(255);
        RuleFor(x => x.MimeType).NotEmpty();
        RuleFor(x => x.FileSize)
            .Must((cmd, size) =>
            {
                var isAudio = cmd.MimeType.StartsWith("audio/");
                return size > 0 && size <= (isAudio ? MaxAudioBytes : MaxVideoBytes);
            })
            .WithMessage("File size exceeds limit.");
    }
}

public class RequestUploadUrlCommandHandler(
    IApplicationDbContext db,
    IStorageService storage)
    : IRequestHandler<RequestUploadUrlCommand, UploadUrlDto>
{
    public async Task<UploadUrlDto> Handle(RequestUploadUrlCommand request, CancellationToken ct)
    {
        var project = await db.Projects
            .FirstOrDefaultAsync(p => p.Id == request.ProjectId && p.UserId == request.UserId, ct)
            ?? throw new InvalidOperationException("Project not found.");

        var mediaType = request.MediaTypeStr.ToLowerInvariant() switch
        {
            "audio" => MediaType.Audio,
            "image" => MediaType.Image,
            _ => MediaType.Video,
        };

        var extension = Path.GetExtension(request.FileName).TrimStart('.');
        var storageKey = $"projects/{request.ProjectId}/media/{Guid.NewGuid()}.{extension}";

        var mediaFile = MediaFile.Create(
            request.ProjectId,
            mediaType,
            request.FileName,
            request.FileSize,
            request.MimeType,
            storageKey);

        db.MediaFiles.Add(mediaFile);
        await db.SaveChangesAsync(ct);

        var signed = await storage.GenerateUploadUrlAsync(
            storageKey,
            request.MimeType,
            TimeSpan.FromMinutes(30),
            ct);

        return new UploadUrlDto(signed.Url, storageKey, mediaFile.Id);
    }
}
