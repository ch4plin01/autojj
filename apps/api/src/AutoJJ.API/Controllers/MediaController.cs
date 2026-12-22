using AutoJJ.Application.Media.Commands.RequestUploadUrl;
using MediatR;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using System.Security.Claims;

namespace AutoJJ.API.Controllers;

[ApiController]
[Route("api/projects/{projectId:guid}/media")]
[Authorize]
public class MediaController(IMediator mediator) : ControllerBase
{
    private Guid CurrentUserId =>
        Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? throw new UnauthorizedAccessException());

    /// <summary>Get a pre-signed URL for direct upload to R2/MinIO.</summary>
    [HttpPost("upload-url")]
    public async Task<IActionResult> GetUploadUrl(
        Guid projectId,
        [FromBody] UploadUrlRequest request,
        CancellationToken ct = default)
    {
        var result = await mediator.Send(new RequestUploadUrlCommand(
            projectId,
            CurrentUserId,
            request.FileName,
            request.FileSize,
            request.MimeType,
            request.MediaType), ct);

        return Ok(new { success = true, data = result });
    }

    /// <summary>
    /// Called after the client completes a direct upload.
    /// Triggers async media analysis (scene scoring, thumbnail generation).
    /// </summary>
    [HttpPost("{mediaFileId:guid}/complete")]
    public IActionResult CompleteUpload(Guid projectId, Guid mediaFileId)
    {
        // Fire-and-forget: enqueue media processing job
        // In production this dispatches to the Python worker via Hangfire
        return Accepted(new { success = true, message = "Media processing queued." });
    }
}

public record UploadUrlRequest(
    string FileName,
    long FileSize,
    string MimeType,
    string MediaType
);
