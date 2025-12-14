using System;
using System.Threading.Tasks;
using Google.Apis.Auth;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Configuration;

[ApiController]
[Route("auth")]
public class AuthController : ControllerBase
{
    private readonly IConfiguration _configuration;

    public AuthController(IConfiguration configuration)
    {
        _configuration = configuration;
    }

    [HttpPost("google")]
    public async Task<IActionResult> GoogleLogin([FromBody] string idToken)
    {
        Console.WriteLine("Received ID Token: " + idToken);
        var payload = await GoogleJsonWebSignature.ValidateAsync(idToken);
        var jwt = JwtHelper.GenerateToken(payload.Email, payload.Name, _configuration);
        return Ok(new { token = jwt });
    }
}